import { useCallback, useEffect, useRef, useState, type Dispatch, type SetStateAction } from 'react';
import { apiClient } from '../../utils/api';
import {
  createFileListLoader,
  createRequestGuard,
  resolveRootSwitchPath,
} from '../../utils/fileManagerRequests';
import { formatBytes } from './utils';
import { invalidatePendingFileRead, type FileItem } from './fileManagerHandlers';

export interface FileRoot {
  key: string;
  containerPath: string;
}

const FILE_MANAGER_POSITIONS_KEY = 'gp_filemanager_positions';
const DEFAULT_POSITION = { root: 'data', path: '/' };

interface FileManagerPosition {
  root: string;
  path: string;
}

function readSavedPositions(): Record<string, FileManagerPosition> {
  try {
    const raw = localStorage.getItem(FILE_MANAGER_POSITIONS_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? (parsed as Record<string, FileManagerPosition>) : {};
  } catch {
    return {};
  }
}

function readSavedPosition(serverId?: number | null): FileManagerPosition {
  if (serverId == null) return { ...DEFAULT_POSITION };
  const saved = readSavedPositions()[String(serverId)];
  if (saved && typeof saved.root === 'string' && typeof saved.path === 'string') {
    return { root: saved.root, path: saved.path };
  }
  return { ...DEFAULT_POSITION };
}

function writeSavedPosition(serverId: number, position: FileManagerPosition): void {
  try {
    const positions = readSavedPositions();
    positions[String(serverId)] = position;
    localStorage.setItem(FILE_MANAGER_POSITIONS_KEY, JSON.stringify(positions));
  } catch {
    // Ignore persistence failures (private mode, quota exceeded, …).
  }
}

interface UseFileManagerStateArgs {
  activeTab: string;
  isOpen: boolean;
  serverId?: number | null;
  containerConfigSaveCount?: number;
}

export function useFileManagerState({ activeTab, isOpen, serverId, containerConfigSaveCount = 0 }: UseFileManagerStateArgs) {
  const [currentPath, setCurrentPath] = useState('/');
  const [currentRoot, setCurrentRootState] = useState('data');
  const [availableRoots, setAvailableRoots] = useState<FileRoot[]>([]);
  const [selectedFile, setSelectedFileState] = useState<FileItem | null>(null);
  const [fileContent, setFileContent] = useState('');
  const [isFileDirty, setIsFileDirty] = useState(false);
  const [pendingFilePath, setPendingFilePath] = useState<string | null>(null);
  const [renamingFile, setRenamingFile] = useState<string | null>(null);
  const [renameValue, setRenameValue] = useState('');
  const [copyPathSuccess, setCopyPathSuccess] = useState(false);
  const [copyContentSuccess, setCopyContentSuccess] = useState(false);
  const [filesLoading, setFilesLoading] = useState(false);
  const [fileLoading, setFileLoading] = useState(false);
  const [fileError, setFileError] = useState<string | null>(null);
  const [filesError, setFilesError] = useState<string | null>(null);
  const [savingFile, setSavingFile] = useState(false);
  const [showCreateEntryModal, setShowCreateEntryModal] = useState(false);
  const [createEntryType, setCreateEntryType] = useState<'file' | 'folder'>('folder');
  const [createEntryName, setCreateEntryName] = useState('');
  const [createEntryError, setCreateEntryError] = useState<string | null>(null);
  const [createEntryLoading, setCreateEntryLoading] = useState(false);
  const [showDeleteEntryModal, setShowDeleteEntryModal] = useState(false);
  const [deleteEntryTarget, setDeleteEntryTarget] = useState<FileItem | null>(null);
  const [deleteEntryLoading, setDeleteEntryLoading] = useState(false);
  const [files, setFiles] = useState<FileItem[]>([{ name: '..', type: 'folder' }]);
  const [selectedItems, setSelectedItems] = useState<string[]>([]);
  const [deleteMultiNames, setDeleteMultiNames] = useState<string[] | null>(null);

  const pendingRestoreRef = useRef<FileManagerPosition | null>(null);
  const listGuardRef = useRef(createRequestGuard());
  const currentRootRef = useRef(currentRoot);

  useEffect(() => {
    currentRootRef.current = currentRoot;
  }, [currentRoot]);

  const setSelectedFile = useCallback<Dispatch<SetStateAction<FileItem | null>>>((next) => {
    if (next === null) {
      invalidatePendingFileRead();
      setFileLoading(false);
    }
    setSelectedFileState(next);
  }, []);

  const setCurrentRoot = useCallback((nextRoot: string) => {
    const nextPath = resolveRootSwitchPath({
      nextRoot,
      pendingRestore: pendingRestoreRef.current,
    });
    pendingRestoreRef.current = null;
    listGuardRef.current.invalidate();
    invalidatePendingFileRead();
    setFileLoading(false);
    setCurrentRootState(nextRoot);
    setCurrentPath(nextPath);
    setSelectedFileState(null);
    setFileContent('');
    setIsFileDirty(false);
    setSelectedItems([]);
  }, []);

  const loadFiles = useCallback(
    async (path: string, rootOverride?: string) => {
      const targetRoot = rootOverride ?? currentRoot;
      const loader = createFileListLoader<FileItem>({
        guard: listGuardRef.current,
        listServerFiles: (sid, p, r) => apiClient.listServerFiles(sid, p, r),
        formatBytes,
        setFilesLoading,
        setFilesError,
        setFiles,
      });
      await loader(serverId, path, targetRoot);
    },
    [serverId, currentRoot]
  );

  useEffect(() => {
    if (!isOpen) {
      listGuardRef.current.invalidate();
      invalidatePendingFileRead();
      setFilesLoading(false);
      setFileLoading(false);
      return;
    }
    const saved = readSavedPosition(serverId);
    listGuardRef.current.invalidate();
    invalidatePendingFileRead();
    pendingRestoreRef.current = null;
    setCurrentRootState(saved.root);
    setCurrentPath(saved.path);
    setSelectedFileState(null);
    setFileContent('');
    setIsFileDirty(false);
    setPendingFilePath(null);
    setFilesError(null);
    setFileError(null);
    setFilesLoading(false);
    setFileLoading(false);
    setSelectedItems([]);
    setDeleteMultiNames(null);
  }, [isOpen, serverId]);

  useEffect(() => {
    if (!isOpen || !serverId) return;
    let cancelled = false;
    apiClient
      .listServerFileRoots(serverId)
      .then((res) => {
        if (cancelled) return;
        setAvailableRoots(res.roots);
        if (res.roots.length > 0 && !res.roots.find((r) => r.key === currentRootRef.current)) {
          setCurrentRoot(res.roots[0].key);
        }
      })
      .catch(() => {
        if (cancelled) return;
        setAvailableRoots([]);
      });
    return () => {
      cancelled = true;
    };
  }, [isOpen, serverId, containerConfigSaveCount, setCurrentRoot]);

  useEffect(() => {
    invalidatePendingFileRead();
    setFileLoading(false);
    setSelectedItems([]);
  }, [currentPath]);

  useEffect(() => {
    if (!isOpen) return;
    if (activeTab !== 'filemanager') return;
    if (!serverId) return;
    void loadFiles(currentPath, currentRoot);
  }, [isOpen, activeTab, currentPath, currentRoot, serverId, loadFiles]);

  useEffect(() => {
    if (!isOpen || serverId == null) return;
    writeSavedPosition(serverId, { root: currentRoot, path: currentPath });
  }, [isOpen, serverId, currentRoot, currentPath]);

  return {
    currentPath,
    setCurrentPath,
    currentRoot,
    setCurrentRoot,
    availableRoots,
    selectedFile,
    setSelectedFile,
    fileContent,
    setFileContent,
    isFileDirty,
    setIsFileDirty,
    pendingFilePath,
    setPendingFilePath,
    renamingFile,
    setRenamingFile,
    renameValue,
    setRenameValue,
    copyPathSuccess,
    setCopyPathSuccess,
    copyContentSuccess,
    setCopyContentSuccess,
    filesLoading,
    fileLoading,
    setFileLoading,
    fileError,
    setFileError,
    filesError,
    setFilesError,
    savingFile,
    setSavingFile,
    showCreateEntryModal,
    setShowCreateEntryModal,
    createEntryType,
    setCreateEntryType,
    createEntryName,
    setCreateEntryName,
    createEntryError,
    setCreateEntryError,
    createEntryLoading,
    setCreateEntryLoading,
    showDeleteEntryModal,
    setShowDeleteEntryModal,
    deleteEntryTarget,
    setDeleteEntryTarget,
    deleteEntryLoading,
    setDeleteEntryLoading,
    files,
    setFiles,
    loadFiles,
    selectedItems,
    setSelectedItems,
    deleteMultiNames,
    setDeleteMultiNames,
  };
}
