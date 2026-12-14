import { getFolderPartsForIsoDate } from '../utils/formatters.ts';
import { fetchDailyCsvFiles, fetchDailyCsvText } from './api.ts';

interface DirectoryHandleLike {
  name: string;
  getDirectoryHandle(name: string, options?: { create?: boolean }): Promise<DirectoryHandleLike>;
  getFileHandle(name: string, options?: { create?: boolean }): Promise<FileHandleLike>;
}

interface FileHandleLike {
  createWritable(): Promise<{
    write(data: string): Promise<void>;
    close(): Promise<void>;
  }>;
}

let connectedBaseHandle: DirectoryHandleLike | null = null;

export function isDesktopFolderApiSupported(): boolean {
  return (
    typeof window !== 'undefined' &&
    typeof (window as unknown as { showDirectoryPicker?: unknown }).showDirectoryPicker === 'function'
  );
}

export function getConnectedDesktopFolderName(): string | null {
  return connectedBaseHandle ? connectedBaseHandle.name : null;
}

export function disconnectDesktopFolder(): void {
  connectedBaseHandle = null;
}

/**
 * Ask the user once to pick their Desktop (or desired parent folder).
 * Creates the "chittamma ricemill" root folder inside it automatically.
 */
export async function connectDesktopFolder(): Promise<{ folderName: string }> {
  if (!isDesktopFolderApiSupported()) {
    throw new Error(
      'Direct Desktop folder sync requires Chrome or Edge on a computer. You can still download any YYYY-MM-DD_Day.csv file below.'
    );
  }

  const picker = (
    window as unknown as {
      showDirectoryPicker: (opts?: {
        id?: string;
        mode?: 'read' | 'readwrite';
        startIn?: string;
      }) => Promise<DirectoryHandleLike>;
    }
  ).showDirectoryPicker;

  try {
    const handle = await picker({
      id: 'chittamma-ricemill-desktop',
      mode: 'readwrite',
      startIn: 'desktop',
    });
    connectedBaseHandle = handle;
    // Pre-create root folder unless user directly picked "chittamma ricemill"
    if (handle.name.toLowerCase() !== 'chittamma ricemill') {
      await handle.getDirectoryHandle('chittamma ricemill', { create: true });
    }
    return { folderName: handle.name };
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') {
      throw new Error('Folder selection cancelled.');
    }
    if (err instanceof DOMException && err.name === 'SecurityError') {
      throw new Error(
        'Browser blocked direct Desktop access inside an embedded preview frame. Open the app in its own browser tab (Chrome/Edge) to connect Desktop, or download the daily CSV directly below.'
      );
    }
    throw err instanceof Error ? err : new Error('Could not connect folder.');
  }
}

async function getMillRootHandle(): Promise<DirectoryHandleLike> {
  if (!connectedBaseHandle) {
    throw new Error('Desktop folder is not connected.');
  }
  if (connectedBaseHandle.name.toLowerCase() === 'chittamma ricemill') {
    return connectedBaseHandle;
  }
  return connectedBaseHandle.getDirectoryHandle('chittamma ricemill', { create: true });
}

/**
 * Write a single day's CSV into:
 * <PickedFolder>/chittamma ricemill/<YYYY>/<MonthName>/<YYYY-MM-DD_DayName>.csv
 */
export async function syncSingleDateToDesktopFolder(isoDate: string): Promise<string | null> {
  if (!connectedBaseHandle) return null;

  const { year, month, fileName, relativePath } = getFolderPartsForIsoDate(isoDate);
  const csvContent = await fetchDailyCsvText(isoDate);

  const millRoot = await getMillRootHandle();
  const yearDir = await millRoot.getDirectoryHandle(year, { create: true });
  const monthDir = await yearDir.getDirectoryHandle(month, { create: true });
  const fileHandle = await monthDir.getFileHandle(fileName, { create: true });
  const writable = await fileHandle.createWritable();
  await writable.write(csvContent);
  await writable.close();

  return relativePath;
}

/**
 * Sync ALL recorded days into the connected Desktop folder hierarchy.
 */
export async function syncAllDatesToDesktopFolder(): Promise<{ count: number; paths: string[] }> {
  if (!connectedBaseHandle) {
    throw new Error('Please connect your Desktop folder first.');
  }
  const files = await fetchDailyCsvFiles();
  const paths: string[] = [];
  for (const f of files) {
    const rel = await syncSingleDateToDesktopFolder(f.isoDate);
    if (rel) paths.push(rel);
  }
  return { count: paths.length, paths };
}
