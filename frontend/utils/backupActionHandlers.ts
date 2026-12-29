import type { Dispatch, SetStateAction } from 'react';
import { isServerDownLike } from './serverRuntime.ts';

export type BackupExecutionMode = 'native' | 'full-image';

export interface BackupExecutionResult {
  ok?: boolean;
  stderr?: string;
  stdout?: string;
  exitCode?: number;
}

interface CreateExecuteBackupNowActionDeps {
  canCreateBackups: boolean;
  serverId?: number | null;
  setBackupNowLoading: Dispatch<SetStateAction<boolean>>;
  setBackupsError: Dispatch<SetStateAction<string | null>>;
  loadBackups: () => Promise<void>;
  createBackup: (
    serverId: number,
    options?: { mode?: BackupExecutionMode }
  ) => Promise<BackupExecutionResult>;
}

export const createExecuteBackupNowAction =
  ({
    canCreateBackups,
    serverId,
    setBackupNowLoading,
    setBackupsError,
    loadBackups,
    createBackup,
  }: CreateExecuteBackupNowActionDeps) =>
  async (mode?: BackupExecutionMode) => {
    if (!canCreateBackups) return;
    if (!serverId) return;
    setBackupNowLoading(true);
    setBackupsError(null);
    try {
      const result = await createBackup(serverId, mode ? { mode } : undefined);
      if (!result?.ok) {
        throw new Error(
          result?.stderr ||
            result?.stdout ||
            `Backup failed (exitCode=${result?.exitCode ?? 'unknown'})`
        );
      }
      await loadBackups();
    } catch (error: any) {
      setBackupsError(error?.response?.data?.error || error?.message || 'Failed to start backup');
    } finally {
      setBackupNowLoading(false);
    }
  };

interface CreateModeBackupNowActionDeps {
  mode: BackupExecutionMode;
  canCreateBackups: boolean;
  serverId?: number | null;
  setShowBackupNowWarningModal: Dispatch<SetStateAction<boolean>>;
  setPendingBackupMode?: Dispatch<SetStateAction<BackupExecutionMode>>;
  executeBackupNow: (mode?: BackupExecutionMode) => Promise<void>;
  getServer: (serverId: number) => Promise<{ status?: string } | null | undefined>;
  hotBackupOnly?: boolean;
  skipWarning?: boolean;
}

export const createModeBackupNowAction =
  ({
    mode,
    canCreateBackups,
    serverId,
    setShowBackupNowWarningModal,
    setPendingBackupMode,
    executeBackupNow,
    getServer,
    hotBackupOnly = false,
    skipWarning = false,
  }: CreateModeBackupNowActionDeps) =>
  async () => {
    if (!canCreateBackups) return;
    if (!serverId) return;

    if (skipWarning) {
      await executeBackupNow(mode);
      return;
    }

    if (hotBackupOnly) {
      setPendingBackupMode?.(mode);
      setShowBackupNowWarningModal(true);
      return;
    }

    try {
      const server = await getServer(serverId);
      if (!isServerDownLike(server?.status)) {
        setPendingBackupMode?.(mode);
        setShowBackupNowWarningModal(true);
        return;
      }
    } catch {
      // If status lookup fails, continue with backup to avoid blocking action.
    }

    await executeBackupNow(mode);
  };

interface CreateBackupNowActionDeps {
  canCreateBackups: boolean;
  serverId?: number | null;
  setShowBackupNowWarningModal: Dispatch<SetStateAction<boolean>>;
  setShowBackupMethodModal?: Dispatch<SetStateAction<boolean>>;
  setPendingBackupMode?: Dispatch<SetStateAction<BackupExecutionMode>>;
  supportsNativeBackup?: boolean;
  supportsFullSnapshot?: boolean;
  executeBackupNow: (mode?: BackupExecutionMode) => Promise<void>;
  getServer: (serverId: number) => Promise<{ status?: string } | null | undefined>;
  hotBackupOnly?: boolean;
  skipWarning?: boolean;
}

export const createBackupNowAction =
  ({
    canCreateBackups,
    serverId,
    setShowBackupNowWarningModal,
    setShowBackupMethodModal,
    setPendingBackupMode,
    supportsNativeBackup = true,
    supportsFullSnapshot = false,
    executeBackupNow,
    getServer,
    hotBackupOnly = false,
    skipWarning = false,
  }: CreateBackupNowActionDeps) =>
  async () => {
    if (!canCreateBackups) return;
    if (!serverId) return;

    if (!supportsNativeBackup && supportsFullSnapshot) {
      await createModeBackupNowAction({
        mode: 'full-image',
        canCreateBackups,
        serverId,
        setShowBackupNowWarningModal,
        setPendingBackupMode,
        executeBackupNow,
        getServer,
      })();
      return;
    }

    if (supportsNativeBackup && supportsFullSnapshot && setShowBackupMethodModal) {
      setShowBackupMethodModal(true);
      return;
    }

    await createModeBackupNowAction({
      mode: 'native',
      canCreateBackups,
      serverId,
      setShowBackupNowWarningModal,
      setPendingBackupMode,
      executeBackupNow,
      getServer,
      hotBackupOnly,
      skipWarning,
    })();
  };
