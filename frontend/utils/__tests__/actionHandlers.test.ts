import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  createBackupNowAction,
  createExecuteBackupNowAction,
  createModeBackupNowAction,
} from '../backupActionHandlers.ts';

const createState = <T,>(initial: T) => {
  let value = initial;
  const calls: T[] = [];
  const setter = (next: T | ((prev: T) => T)) => {
    value = typeof next === 'function' ? (next as (prev: T) => T)(value) : next;
    calls.push(value);
  };
  return { get: () => value, calls, setter };
};

describe('createExecuteBackupNowAction', () => {
  it('guards when permission is missing or serverId is absent', async () => {
    const loading = createState(false);
    const error = createState<string | null>(null);
    let apiCalls = 0;
    let loadCalls = 0;

    const noPerm = createExecuteBackupNowAction({
      canCreateBackups: false,
      serverId: 1,
      setBackupNowLoading: loading.setter,
      setBackupsError: error.setter,
      loadBackups: async () => { loadCalls += 1; },
      createBackup: async () => { apiCalls += 1; return { ok: true }; },
    });
    await noPerm('native');

    const noServer = createExecuteBackupNowAction({
      canCreateBackups: true,
      serverId: null,
      setBackupNowLoading: loading.setter,
      setBackupsError: error.setter,
      loadBackups: async () => { loadCalls += 1; },
      createBackup: async () => { apiCalls += 1; return { ok: true }; },
    });
    await noServer('full-image');

    assert.equal(apiCalls, 0);
    assert.equal(loadCalls, 0);
    assert.equal(loading.calls.length, 0);
  });

  it('passes mode to createBackup and reloads backups on success', async () => {
    const loading = createState(false);
    const error = createState<string | null>('stale error');
    const modes: Array<'native' | 'full-image' | undefined> = [];
    let loadCalls = 0;

    const exec = createExecuteBackupNowAction({
      canCreateBackups: true,
      serverId: 42,
      setBackupNowLoading: loading.setter,
      setBackupsError: error.setter,
      loadBackups: async () => { loadCalls += 1; },
      createBackup: async (_serverId, opts) => {
        modes.push(opts?.mode);
        return { ok: true };
      },
    });

    await exec('full-image');

    assert.deepEqual(modes, ['full-image']);
    assert.equal(loadCalls, 1);
    assert.deepEqual(loading.calls, [true, false]);
    assert.equal(error.get(), null);
  });

  it('captures stderr/exitCode when backup returns ok: false', async () => {
    const loading = createState(false);
    const error = createState<string | null>(null);
    let loadCalls = 0;

    const exec = createExecuteBackupNowAction({
      canCreateBackups: true,
      serverId: 7,
      setBackupNowLoading: loading.setter,
      setBackupsError: error.setter,
      loadBackups: async () => { loadCalls += 1; },
      createBackup: async () => ({ ok: false, stderr: 'disk full', exitCode: 1 }),
    });

    await exec('full-image');

    assert.equal(loadCalls, 0);
    assert.equal(error.get(), 'disk full');
    assert.deepEqual(loading.calls, [true, false]);
  });
});

describe('createModeBackupNowAction', () => {
  it('shows warning modal with full-image pending mode when server is running', async () => {
    const warningModal = createState(false);
    const pendingMode = createState<'native' | 'full-image'>('native');
    const executedModes: Array<'native' | 'full-image' | undefined> = [];

    const runFullSnapshot = createModeBackupNowAction({
      mode: 'full-image',
      canCreateBackups: true,
      serverId: 10,
      setShowBackupNowWarningModal: warningModal.setter,
      setPendingBackupMode: pendingMode.setter,
      executeBackupNow: async (mode) => { executedModes.push(mode); },
      getServer: async () => ({ status: 'running' }),
    });

    await runFullSnapshot();

    assert.equal(warningModal.get(), true);
    assert.equal(pendingMode.get(), 'full-image');
    assert.deepEqual(executedModes, []);
  });

  it('executes full-image directly when server is stopped', async () => {
    const warningModal = createState(false);
    const pendingMode = createState<'native' | 'full-image'>('native');
    const executedModes: Array<'native' | 'full-image' | undefined> = [];

    const runFullSnapshot = createModeBackupNowAction({
      mode: 'full-image',
      canCreateBackups: true,
      serverId: 10,
      setShowBackupNowWarningModal: warningModal.setter,
      setPendingBackupMode: pendingMode.setter,
      executeBackupNow: async (mode) => { executedModes.push(mode); },
      getServer: async () => ({ status: 'stopped' }),
    });

    await runFullSnapshot();

    assert.equal(warningModal.get(), false);
    assert.deepEqual(executedModes, ['full-image']);
  });

  it('continues backup when getServer lookup fails', async () => {
    const warningModal = createState(false);
    const pendingMode = createState<'native' | 'full-image'>('native');
    const executedModes: Array<'native' | 'full-image' | undefined> = [];

    const runNative = createModeBackupNowAction({
      mode: 'native',
      canCreateBackups: true,
      serverId: 10,
      setShowBackupNowWarningModal: warningModal.setter,
      setPendingBackupMode: pendingMode.setter,
      executeBackupNow: async (mode) => { executedModes.push(mode); },
      getServer: async () => { throw new Error('network error'); },
    });

    await runNative();

    assert.equal(warningModal.get(), false);
    assert.deepEqual(executedModes, ['native']);
  });

  it('shows warning modal immediately when hotBackupOnly is true without calling getServer', async () => {
    const warningModal = createState(false);
    const pendingMode = createState<'native' | 'full-image'>('native');
    let getServerCalls = 0;

    const runNative = createModeBackupNowAction({
      mode: 'native',
      canCreateBackups: true,
      serverId: 10,
      hotBackupOnly: true,
      setShowBackupNowWarningModal: warningModal.setter,
      setPendingBackupMode: pendingMode.setter,
      executeBackupNow: async () => {},
      getServer: async () => { getServerCalls += 1; return { status: 'stopped' }; },
    });

    await runNative();

    assert.equal(getServerCalls, 0);
    assert.equal(warningModal.get(), true);
    assert.equal(pendingMode.get(), 'native');
  });

  it('skips warning modal when skipWarning is true', async () => {
    const warningModal = createState(false);
    const pendingMode = createState<'native' | 'full-image'>('native');
    const executedModes: Array<'native' | 'full-image' | undefined> = [];
    let getServerCalls = 0;

    const runNative = createModeBackupNowAction({
      mode: 'native',
      canCreateBackups: true,
      serverId: 10,
      skipWarning: true,
      setShowBackupNowWarningModal: warningModal.setter,
      setPendingBackupMode: pendingMode.setter,
      executeBackupNow: async (mode) => { executedModes.push(mode); },
      getServer: async () => { getServerCalls += 1; return { status: 'running' }; },
    });

    await runNative();

    assert.equal(getServerCalls, 0);
    assert.equal(warningModal.get(), false);
    assert.deepEqual(executedModes, ['native']);
  });
});

describe('createBackupNowAction', () => {
  it('opens method choice modal when both native and full snapshot are supported', async () => {
    const methodModal = createState(false);
    const warningModal = createState(false);
    const executedModes: Array<'native' | 'full-image' | undefined> = [];

    const handleBackupNow = createBackupNowAction({
      canCreateBackups: true,
      serverId: 5,
      supportsNativeBackup: true,
      supportsFullSnapshot: true,
      setShowBackupMethodModal: methodModal.setter,
      setShowBackupNowWarningModal: warningModal.setter,
      executeBackupNow: async (mode) => { executedModes.push(mode); },
      getServer: async () => ({ status: 'running' }),
    });

    await handleBackupNow();

    assert.equal(methodModal.get(), true);
    assert.equal(warningModal.get(), false);
    assert.deepEqual(executedModes, []);
  });

  it('checks busy status and warns before full snapshot when only full snapshot is supported', async () => {
    const methodModal = createState(false);
    const warningModal = createState(false);
    const pendingMode = createState<'native' | 'full-image'>('native');
    const executedModes: Array<'native' | 'full-image' | undefined> = [];

    const handleBackupNow = createBackupNowAction({
      canCreateBackups: true,
      serverId: 5,
      supportsNativeBackup: false,
      supportsFullSnapshot: true,
      setShowBackupMethodModal: methodModal.setter,
      setShowBackupNowWarningModal: warningModal.setter,
      setPendingBackupMode: pendingMode.setter,
      executeBackupNow: async (mode) => { executedModes.push(mode); },
      getServer: async () => ({ status: 'running' }),
    });

    await handleBackupNow();

    assert.equal(methodModal.get(), false);
    assert.equal(warningModal.get(), true);
    assert.equal(pendingMode.get(), 'full-image');
    assert.deepEqual(executedModes, []);
  });

  it('runs native busy-check flow when only native backup is supported', async () => {
    const warningModal = createState(false);
    const pendingMode = createState<'native' | 'full-image'>('full-image');
    const executedModes: Array<'native' | 'full-image' | undefined> = [];

    const handleBackupNow = createBackupNowAction({
      canCreateBackups: true,
      serverId: 5,
      supportsNativeBackup: true,
      supportsFullSnapshot: false,
      setShowBackupNowWarningModal: warningModal.setter,
      setPendingBackupMode: pendingMode.setter,
      executeBackupNow: async (mode) => { executedModes.push(mode); },
      getServer: async () => ({ status: 'running' }),
    });

    await handleBackupNow();

    assert.equal(warningModal.get(), true);
    assert.equal(pendingMode.get(), 'native');
    assert.deepEqual(executedModes, []);
  });
});
