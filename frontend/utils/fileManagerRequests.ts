export interface RequestGuard {
  next(): number;
  isLatest(id: number): boolean;
  invalidate(): void;
}

export function createRequestGuard(): RequestGuard {
  let current = 0;
  return {
    next() {
      current += 1;
      return current;
    },
    isLatest(id: number) {
      return current > 0 && id === current;
    },
    invalidate() {
      current += 1;
    },
  };
}

export interface FileEntryLike {
  name: string;
  type: string;
  size: number;
  modifiedAt?: string;
}

export interface FileItemLike {
  name: string;
  type: 'file' | 'folder' | 'symlink';
  size?: string;
  sizeBytes?: number;
  modified?: string;
}

export function mapListEntriesToItems(
  entries: FileEntryLike[],
  path: string,
  formatBytes: (bytes: number) => string
): FileItemLike[] {
  const mapped: FileItemLike[] = entries.map((entry) => {
    const isDir = entry.type === 'dir';
    const isSymlink = entry.type === 'symlink';
    return {
      name: entry.name,
      type: isDir ? 'folder' : isSymlink ? 'symlink' : 'file',
      size: isDir ? undefined : formatBytes(entry.size),
      sizeBytes: isDir ? undefined : entry.size,
      modified: entry.modifiedAt,
    };
  });

  return path !== '/' ? [{ name: '..', type: 'folder' }, ...mapped] : mapped;
}

export interface CreateFileListLoaderDeps<TItem extends FileItemLike = FileItemLike> {
  guard: RequestGuard;
  listServerFiles: (
    serverId: number,
    path: string,
    root: string
  ) => Promise<{ path: string; entries: FileEntryLike[] }>;
  formatBytes: (bytes: number) => string;
  setFilesLoading: (loading: boolean) => void;
  setFilesError: (error: string | null) => void;
  setFiles: (items: TItem[]) => void;
}

export function createFileListLoader<TItem extends FileItemLike = FileItemLike>({
  guard,
  listServerFiles,
  formatBytes,
  setFilesLoading,
  setFilesError,
  setFiles,
}: CreateFileListLoaderDeps<TItem>) {
  return async (serverId: number | null | undefined, path: string, root: string): Promise<void> => {
    if (!serverId) return;
    const token = guard.next();
    setFilesLoading(true);
    setFilesError(null);
    try {
      const result = await listServerFiles(serverId, path, root);
      if (!guard.isLatest(token)) return;
      const items = mapListEntriesToItems(result.entries, result.path, formatBytes) as TItem[];
      setFiles(items);
    } catch (error: any) {
      if (!guard.isLatest(token)) return;
      setFilesError(error?.response?.data?.error || error?.message || 'Failed to load files');
    } finally {
      if (guard.isLatest(token)) {
        setFilesLoading(false);
      }
    }
  };
}

export interface CreateFileReadControllerDeps {
  guard: RequestGuard;
  readServerFile: (serverId: number, filePath: string, root: string) => Promise<string | null | undefined>;
  setFileContent: (content: string) => void;
  setSelectedFile: (file: null) => void;
  setFileError: (error: string | null) => void;
  setFilesError: (error: string | null) => void;
  setFileLoading: (loading: boolean) => void;
}

export interface LoadFileParams {
  serverId: number;
  filePath: string;
  root: string;
  tooLargeMessage: string;
}

export function createFileReadController({
  guard,
  readServerFile,
  setFileContent,
  setSelectedFile,
  setFileError,
  setFilesError,
  setFileLoading,
}: CreateFileReadControllerDeps) {
  return {
    invalidate() {
      guard.invalidate();
    },
    async loadFile({ serverId, filePath, root, tooLargeMessage }: LoadFileParams): Promise<void> {
      const token = guard.next();
      setFileLoading(true);
      try {
        const content = await readServerFile(serverId, filePath, root);
        if (!guard.isLatest(token)) return;
        setFileContent(content ?? '');
      } catch (error: any) {
        if (!guard.isLatest(token)) return;
        if (error?.response?.status === 413) {
          setSelectedFile(null);
          setFilesError(tooLargeMessage);
          return;
        }
        setFileError(error?.response?.data?.error || error?.message || 'Failed to load file');
      } finally {
        if (guard.isLatest(token)) {
          setFileLoading(false);
        }
      }
    },
  };
}

export function resolveRootSwitchPath(params: {
  nextRoot: string;
  pendingRestore: { root: string; path: string } | null;
}): string {
  const { nextRoot, pendingRestore } = params;
  return pendingRestore && pendingRestore.root === nextRoot ? pendingRestore.path : '/';
}
