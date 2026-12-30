import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  createFileListLoader,
  createFileReadController,
  createRequestGuard,
  mapListEntriesToItems,
  resolveRootSwitchPath,
  type FileItemLike,
} from '../fileManagerRequests.ts';

function createDeferred<T>() {
  let resolve!: (value: T | PromiseLike<T>) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

function createState<T>(initial: T) {
  let value = initial;
  const calls: T[] = [];
  const setter = (next: T) => {
    value = next;
    calls.push(next);
  };
  return { get: () => value, calls, setter };
}

const formatBytes = (bytes: number) => `${bytes} B`;

describe('createRequestGuard', () => {
  it('issues strictly increasing tokens and marks only the latest as current', () => {
    const guard = createRequestGuard();
    assert.equal(guard.isLatest(0), false);
    assert.equal(guard.isLatest(1), false);

    const t1 = guard.next();
    assert.equal(guard.isLatest(t1), true);

    const t2 = guard.next();
    assert.ok(t2 > t1);
    assert.equal(guard.isLatest(t1), false);
    assert.equal(guard.isLatest(t2), true);
  });

  it('invalidates the active token so subsequent checks fail', () => {
    const guard = createRequestGuard();
    const token = guard.next();
    assert.equal(guard.isLatest(token), true);

    guard.invalidate();
    assert.equal(guard.isLatest(token), false);

    const next = guard.next();
    assert.ok(next > token);
    assert.equal(guard.isLatest(next), true);
  });
});

describe('mapListEntriesToItems', () => {
  it('maps dir, symlink, and file entries and prepends ".." for non-root paths', () => {
    const items = mapListEntriesToItems(
      [
        { name: 'mods', type: 'dir', size: 4096, modifiedAt: '2026-01-01' },
        { name: 'latest.log', type: 'symlink', size: 12, modifiedAt: '2026-01-02' },
        { name: 'server.properties', type: 'file', size: 512, modifiedAt: '2026-01-03' },
      ],
      '/config',
      formatBytes
    );

    assert.deepEqual(items, [
      { name: '..', type: 'folder' },
      { name: 'mods', type: 'folder', size: undefined, sizeBytes: undefined, modified: '2026-01-01' },
      { name: 'latest.log', type: 'symlink', size: '12 B', sizeBytes: 12, modified: '2026-01-02' },
      { name: 'server.properties', type: 'file', size: '512 B', sizeBytes: 512, modified: '2026-01-03' },
    ]);
  });

  it('omits ".." when path is "/"', () => {
    const items = mapListEntriesToItems(
      [{ name: 'world', type: 'dir', size: 0, modifiedAt: '2026-01-01' }],
      '/',
      formatBytes
    );

    assert.equal(items.length, 1);
    assert.equal(items[0].name, 'world');
  });
});

describe('createFileListLoader', () => {
  it('returns immediately when serverId is missing without touching state', async () => {
    const guard = createRequestGuard();
    const loading = createState(false);
    const error = createState<string | null>(null);
    const files = createState<FileItemLike[]>([]);
    let apiCalls = 0;

    const load = createFileListLoader({
      guard,
      listServerFiles: async () => {
        apiCalls += 1;
        return { path: '/', entries: [] };
      },
      formatBytes,
      setFilesLoading: loading.setter,
      setFilesError: error.setter,
      setFiles: files.setter,
    });

    await load(null, '/', 'data');
    await load(undefined, '/', 'data');

    assert.equal(apiCalls, 0);
    assert.deepEqual(loading.calls, []);
    assert.deepEqual(error.calls, []);
    assert.deepEqual(files.calls, []);
  });

  it('keeps fast request B when slow request A resolves later and does not clear loading prematurely', async () => {
    const guard = createRequestGuard();
    const loading = createState(false);
    const error = createState<string | null>(null);
    const files = createState<FileItemLike[]>([]);

    const reqA = createDeferred<{ path: string; entries: Array<{ name: string; type: string; size: number }> }>();
    const reqB = createDeferred<{ path: string; entries: Array<{ name: string; type: string; size: number }> }>();
    const requested: Array<{ path: string; root: string }> = [];

    const load = createFileListLoader({
      guard,
      listServerFiles: (_serverId, path, root) => {
        requested.push({ path, root });
        return path === '/a' ? reqA.promise : reqB.promise;
      },
      formatBytes,
      setFilesLoading: loading.setter,
      setFilesError: error.setter,
      setFiles: files.setter,
    });

    const pA = load(7, '/a', 'data');
    const pB = load(7, '/b', 'logs');

    assert.deepEqual(requested, [
      { path: '/a', root: 'data' },
      { path: '/b', root: 'logs' },
    ]);

    reqB.resolve({ path: '/b', entries: [{ name: 'b.log', type: 'file', size: 20 }] });
    await pB;

    assert.equal(loading.get(), false);
    assert.deepEqual(
      files.get().map((f) => f.name),
      ['..', 'b.log']
    );

    const loadingCallsAfterB = loading.calls.length;
    reqA.resolve({ path: '/a', entries: [{ name: 'a.txt', type: 'file', size: 10 }] });
    await pA;

    assert.deepEqual(
      files.get().map((f) => f.name),
      ['..', 'b.log']
    );
    assert.equal(loading.calls.length, loadingCallsAfterB);
  });

  it('ignores late errors from a superseded request', async () => {
    const guard = createRequestGuard();
    const loading = createState(false);
    const error = createState<string | null>(null);
    const files = createState<FileItemLike[]>([]);

    const reqA = createDeferred<{ path: string; entries: Array<{ name: string; type: string; size: number }> }>();
    const reqB = createDeferred<{ path: string; entries: Array<{ name: string; type: string; size: number }> }>();

    const load = createFileListLoader({
      guard,
      listServerFiles: (_serverId, path) => (path === '/a' ? reqA.promise : reqB.promise),
      formatBytes,
      setFilesLoading: loading.setter,
      setFilesError: error.setter,
      setFiles: files.setter,
    });

    const pA = load(7, '/a', 'data');
    const pB = load(7, '/b', 'data');

    reqB.resolve({ path: '/', entries: [{ name: 'ok.txt', type: 'file', size: 5 }] });
    await pB;

    assert.equal(error.get(), null);
    assert.deepEqual(
      files.get().map((f) => f.name),
      ['ok.txt']
    );

    reqA.reject({ response: { data: { error: 'Not found' } } });
    await pA;

    assert.equal(error.get(), null);
    assert.deepEqual(
      files.get().map((f) => f.name),
      ['ok.txt']
    );
  });

  it('suppresses pending response and error when invalidated mid-flight', async () => {
    const guard = createRequestGuard();
    const loading = createState(false);
    const error = createState<string | null>(null);
    const files = createState<FileItemLike[]>([]);

    const reqA = createDeferred<{ path: string; entries: Array<{ name: string; type: string; size: number }> }>();
    const load = createFileListLoader({
      guard,
      listServerFiles: () => reqA.promise,
      formatBytes,
      setFilesLoading: loading.setter,
      setFilesError: error.setter,
      setFiles: files.setter,
    });

    const pA = load(7, '/slow', 'data');
    assert.equal(loading.get(), true);

    guard.invalidate();
    reqA.resolve({ path: '/slow', entries: [{ name: 'stale.txt', type: 'file', size: 1 }] });
    await pA;

    assert.deepEqual(files.calls, []);
    assert.deepEqual(loading.calls, [true]);
    assert.deepEqual(error.calls, [null]);
  });
});

describe('createFileReadController', () => {
  it('ignores slow file A content and finally when fast file B opens', async () => {
    const guard = createRequestGuard();
    const content = createState('');
    const selectedFile = createState<FileItemLike | null>(null);
    const fileError = createState<string | null>(null);
    const filesError = createState<string | null>(null);
    const fileLoading = createState(false);

    const readA = createDeferred<string>();
    const readB = createDeferred<string>();

    const controller = createFileReadController({
      guard,
      readServerFile: (_serverId, path) => (path === '/a.txt' ? readA.promise : readB.promise),
      setFileContent: content.setter,
      setSelectedFile: selectedFile.setter,
      setFileError: fileError.setter,
      setFilesError: filesError.setter,
      setFileLoading: fileLoading.setter,
    });

    const pA = controller.loadFile({ serverId: 1, filePath: '/a.txt', root: 'data', tooLargeMessage: 'too large' });
    const pB = controller.loadFile({ serverId: 1, filePath: '/b.txt', root: 'data', tooLargeMessage: 'too large' });

    readB.resolve('content-B');
    await pB;

    assert.equal(content.get(), 'content-B');
    assert.equal(fileLoading.get(), false);
    const loadingCallsAfterB = fileLoading.calls.length;

    readA.resolve('content-A');
    await pA;

    assert.equal(content.get(), 'content-B');
    assert.equal(fileLoading.calls.length, loadingCallsAfterB);
  });

  it('drops late content and late 413/network errors after invalidation', async () => {
    const guard = createRequestGuard();
    const content = createState('');
    const selectedFile = createState<FileItemLike | null>({ name: 'a.txt', type: 'file' });
    const fileError = createState<string | null>(null);
    const filesError = createState<string | null>(null);
    const fileLoading = createState(false);

    const readA = createDeferred<string>();
    const readB = createDeferred<string>();

    const controller = createFileReadController({
      guard,
      readServerFile: (_serverId, path) => (path === '/a.txt' ? readA.promise : readB.promise),
      setFileContent: content.setter,
      setSelectedFile: selectedFile.setter,
      setFileError: fileError.setter,
      setFilesError: filesError.setter,
      setFileLoading: fileLoading.setter,
    });

    const pA = controller.loadFile({ serverId: 1, filePath: '/a.txt', root: 'data', tooLargeMessage: 'too large' });
    controller.invalidate();
    readA.reject({ response: { status: 413 } });
    await pA;

    assert.deepEqual(selectedFile.calls, []);
    assert.deepEqual(filesError.calls, []);
    assert.deepEqual(fileError.calls, []);

    const pB = controller.loadFile({ serverId: 1, filePath: '/b.txt', root: 'data', tooLargeMessage: 'too large' });
    controller.invalidate();
    readB.reject(new Error('network boom'));
    await pB;

    assert.deepEqual(fileError.calls, []);
  });

  it('clears selectedFile and sets filesError on 413 when still latest', async () => {
    const guard = createRequestGuard();
    const content = createState('');
    const selectedFile = createState<FileItemLike | null>({ name: 'huge.log', type: 'file' });
    const fileError = createState<string | null>(null);
    const filesError = createState<string | null>(null);
    const fileLoading = createState(false);

    const controller = createFileReadController({
      guard,
      readServerFile: async () => {
        throw { response: { status: 413 } };
      },
      setFileContent: content.setter,
      setSelectedFile: selectedFile.setter,
      setFileError: fileError.setter,
      setFilesError: filesError.setter,
      setFileLoading: fileLoading.setter,
    });

    await controller.loadFile({
      serverId: 1,
      filePath: '/huge.log',
      root: 'data',
      tooLargeMessage: 'Too large!',
    });

    assert.equal(selectedFile.get(), null);
    assert.equal(filesError.get(), 'Too large!');
    assert.equal(fileError.get(), null);
    assert.equal(fileLoading.get(), false);
  });

  it('sets fileError on non-413 errors when still latest', async () => {
    const guard = createRequestGuard();
    const content = createState('');
    const selectedFile = createState<FileItemLike | null>({ name: 'secret.txt', type: 'file' });
    const fileError = createState<string | null>(null);
    const filesError = createState<string | null>(null);
    const fileLoading = createState(false);

    const controller = createFileReadController({
      guard,
      readServerFile: async () => {
        throw { response: { data: { error: 'Permission denied' } } };
      },
      setFileContent: content.setter,
      setSelectedFile: selectedFile.setter,
      setFileError: fileError.setter,
      setFilesError: filesError.setter,
      setFileLoading: fileLoading.setter,
    });

    await controller.loadFile({
      serverId: 1,
      filePath: '/secret.txt',
      root: 'data',
      tooLargeMessage: 'Too large!',
    });

    assert.equal(selectedFile.get()?.name, 'secret.txt');
    assert.equal(fileError.get(), 'Permission denied');
    assert.equal(filesError.get(), null);
    assert.equal(fileLoading.get(), false);
  });
});

describe('resolveRootSwitchPath', () => {
  it('restores the saved path when pendingRestore matches nextRoot', () => {
    assert.equal(
      resolveRootSwitchPath({
        nextRoot: 'logs',
        pendingRestore: { root: 'logs', path: '/2026/errors' },
      }),
      '/2026/errors'
    );
  });

  it('falls back to "/" when pendingRestore is null or belongs to another root', () => {
    assert.equal(resolveRootSwitchPath({ nextRoot: 'logs', pendingRestore: null }), '/');
    assert.equal(
      resolveRootSwitchPath({
        nextRoot: 'config',
        pendingRestore: { root: 'logs', path: '/2026/errors' },
      }),
      '/'
    );
  });
});

describe('apiClient method binding regression', () => {
  it('preserves `this.client` when list/read wrappers call a class instance', async () => {
    class FakeApiClient {
      private client = { tag: 'ok' };
      async listServerFiles(_serverId: number, path: string, _root: string) {
        if (!this.client?.tag) throw new Error('missing client');
        return { path, entries: [{ name: 'server.cfg', type: 'file', size: 10, modifiedAt: '2026-01-01T00:00:00Z' }] };
      }
      async readServerFile(_serverId: number, _filePath: string, _root: string) {
        if (!this.client?.tag) throw new Error('missing client');
        return 'hello';
      }
    }

    const fake = new FakeApiClient();
    const files = createState<FileItem[]>([]);
    const filesError = createState<string | null>(null);
    const filesLoading = createState(false);

    const loader = createFileListLoader<FileItem>({
      guard: createRequestGuard(),
      listServerFiles: (sid, p, r) => fake.listServerFiles(sid, p, r),
      formatBytes: (b) => `${b} B`,
      setFilesLoading: filesLoading.setter,
      setFilesError: filesError.setter,
      setFiles: files.setter,
    });
    await loader(1, '/', 'data');
    assert.equal(filesError.get(), null);
    assert.deepEqual(files.get().map((f) => f.name), ['server.cfg']);

    const content = createState('');
    const selectedFile = createState<FileItem | null>({ name: 'server.cfg', type: 'file' });
    const fileError = createState<string | null>(null);
    const fileLoading = createState(false);

    const reader = createFileReadController({
      guard: createRequestGuard(),
      readServerFile: (sid, p, r) => fake.readServerFile(sid, p, r),
      setFileContent: content.setter,
      setSelectedFile: selectedFile.setter,
      setFileError: fileError.setter,
      setFilesError: filesError.setter,
      setFileLoading: fileLoading.setter,
    });
    await reader.loadFile({ serverId: 1, filePath: '/server.cfg', root: 'data', tooLargeMessage: 'too large' });
    assert.equal(fileError.get(), null);
    assert.equal(content.get(), 'hello');
  });

  it('does not pass unbound apiClient methods in useFileManagerState or fileManagerHandlers', () => {
    const files = [
      new URL('../../components/serverSettings/useFileManagerState.ts', import.meta.url),
      new URL('../../components/serverSettings/fileManagerHandlers.ts', import.meta.url),
    ];
    for (const fileUrl of files) {
      const source = readFileSync(fileUrl, 'utf8');
      assert.doesNotMatch(
        source,
        /:\s*apiClient\.\w+\s*[,}]/,
        `Found unbound apiClient method reference in ${fileUrl.pathname}`
      );
    }
  });
});
