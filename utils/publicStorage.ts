import { Directory, File, FileMode } from 'expo-file-system';
import {
  copyUrisToDestinationNative,
  isNativeFileCopyAvailable,
} from './nativeStreamGrabber';

export interface PublicMediaTargetMeta {
  title: string;
  mediaType: 'movie' | 'tv';
  season?: number;
  episode?: number;
  episodeName?: string;
  quality?: string;
  customFileName?: string;
}

export interface PublicExportResult {
  publicUri: string;
  displayPath: string;
  bytesWritten: number;
}

const STREAM_CHUNK_BYTES = 4 * 1024 * 1024;
const PROGRESS_THROTTLE_MS = 250;

/**
 * Normalizes a file or directory name so it works safely across Android SAF,
 * exFAT, and iOS filesystems.
 */
export function sanitizeFileSystemName(raw: string, fallback = 'Video'): string {
  const cleaned = raw
    .replace(/[<>:"/\\|?*\u0000-\u001F]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/^\.+|\.+$/g, '')
    .trim();
  if (!cleaned) return fallback;
  return cleaned.slice(0, 72).trim() || fallback;
}

/**
 * Extracts the human-readable final segment from a SAF `content://` or `file://` URI.
 */
export function extractSafEntryName(uri: string): string {
  const clean = uri.replace(/\/+$/, '');
  let decoded = clean;
  try {
    decoded = decodeURIComponent(clean);
  } catch {
    // Keep undecoded string
  }

  const docIdx = decoded.lastIndexOf('/document/');
  const treeIdx = decoded.lastIndexOf('/tree/');
  const markerIdx = docIdx >= 0 ? docIdx : treeIdx;
  if (markerIdx >= 0) {
    const afterMarker = decoded
      .slice(markerIdx)
      .replace(/^\/(?:document|tree)\//, '');
    const colonIdx = afterMarker.indexOf(':');
    const relative = colonIdx >= 0 ? afterMarker.slice(colonIdx + 1) : afterMarker;
    const parts = relative.split('/').filter(Boolean);
    if (parts.length > 0) {
      return parts[parts.length - 1];
    }
    return 'Internal Storage';
  }

  const fallbackParts = decoded.split('/').filter(Boolean);
  return fallbackParts[fallbackParts.length - 1] ?? decoded;
}

/**
 * Formats a concise human-readable label for a picked phone storage directory.
 */
export function formatPublicFolderLabel(rootUri?: string): string {
  if (!rootUri) return 'Not selected';
  const tail = extractSafEntryName(rootUri);
  return tail.toLowerCase() === 'imax' ? 'imax' : `${tail}/imax`;
}

/**
 * Opens Android/iOS native folder picker so the app receives persistent write
 * permission for a user-visible directory (such as Movies or Download).
 */
export async function pickPhoneStorageFolder(): Promise<{
  uri: string;
  label: string;
}> {
  const picked = await Directory.pickDirectoryAsync();
  // Ensure top-level `imax` folder exists right away so user sees it in Files app.
  const imaxDir = getOrCreateChildDirectory(picked, 'imax');
  const label = formatPublicFolderLabel(picked.uri);
  // Touch imaxDir.uri to ensure handle stays valid
  if (!imaxDir.uri) {
    throw new Error('Could not access imax folder inside selected directory.');
  }
  return { uri: picked.uri, label };
}

/**
 * Checks if a previously picked SAF/local directory is still accessible.
 */
export function isPublicDirectoryAccessible(rootUri?: string): boolean {
  if (!rootUri) return false;
  try {
    const dir = new Directory(rootUri);
    return dir.exists;
  } catch {
    return false;
  }
}

function getOrCreateChildDirectory(parent: Directory, folderName: string): Directory {
  const safeName = sanitizeFileSystemName(folderName, 'Folder');
  try {
    const entries = parent.list();
    const existing = entries.find(
      (entry): entry is Directory =>
        entry instanceof Directory &&
        extractSafEntryName(entry.uri).toLowerCase() === safeName.toLowerCase()
    );
    if (existing) {
      return existing;
    }
  } catch {
    // Directory may not support list or be newly created; fall through to createDirectory.
  }
  return parent.createDirectory(safeName);
}

function replaceChildFile(parent: Directory, fileName: string, mimeType: string): File {
  try {
    const entries = parent.list();
    const existing = entries.find(
      (entry): entry is File =>
        entry instanceof File &&
        extractSafEntryName(entry.uri).toLowerCase() === fileName.toLowerCase()
    );
    if (existing) {
      existing.delete();
    }
  } catch {
    // Best-effort duplicate check
  }
  return parent.createFile(fileName, mimeType);
}

/**
 * Builds the `imax/<Movie>` or `imax/<Show>/Season <N>` folder layout and filename.
 */
export function buildPublicMediaTarget(
  meta: PublicMediaTargetMeta,
  ext: 'mp4' | 'ts'
): {
  folders: string[];
  fileName: string;
  displayPath: string;
} {
  const safeTitle = sanitizeFileSystemName(meta.title, 'IMAX Video');
  const qTag = meta.quality ? ` (${meta.quality})` : '';
  const strippedCustom = meta.customFileName
    ? sanitizeFileSystemName(
        meta.customFileName.replace(/\.(mp4|ts|m3u8|mkv|webm|mov)$/i, ''),
        ''
      )
    : '';

  if (meta.mediaType === 'tv') {
    const sNum = meta.season ?? 1;
    const eNum = meta.episode ?? 1;
    const seasonFolder = `Season ${sNum}`;
    const seCode = `S${String(sNum).padStart(2, '0')}E${String(eNum).padStart(2, '0')}`;
    const epSuffix = meta.episodeName
      ? ` - ${sanitizeFileSystemName(meta.episodeName, '')}`
      : '';
    const baseName =
      strippedCustom ||
      sanitizeFileSystemName(`${safeTitle} - ${seCode}${epSuffix}${qTag}`, seCode);
    const fileName = `${baseName}.${ext}`;
    return {
      folders: [safeTitle, seasonFolder],
      fileName,
      displayPath: `imax/${safeTitle}/${seasonFolder}/${fileName}`,
    };
  }

  const baseName = strippedCustom || sanitizeFileSystemName(`${safeTitle}${qTag}`, safeTitle);
  const fileName = `${baseName}.${ext}`;
  return {
    folders: [safeTitle],
    fileName,
    displayPath: `imax/${safeTitle}/${fileName}`,
  };
}

/**
 * Streams one or more local source files sequentially into a single file
 * inside the user-visible `<picked>/imax/<Show or Movie>/` folder.
 */
export async function exportFilesToPublicImaxFolder(options: {
  publicRootUri: string;
  sourceFiles: File[];
  ext: 'mp4' | 'ts';
  mimeType: string;
  meta: PublicMediaTargetMeta;
  signal?: AbortSignal;
  onProgress?: (percent: number, writtenBytes: number, totalBytes: number) => void;
}): Promise<PublicExportResult> {
  const {
    publicRootUri,
    sourceFiles,
    ext,
    mimeType,
    meta,
    signal,
    onProgress,
  } = options;

  if (sourceFiles.length === 0) {
    throw new Error('No source video files available to save.');
  }

  const rootDir = new Directory(publicRootUri);
  if (!rootDir.exists) {
    throw new Error('Selected phone storage folder is no longer accessible.');
  }

  const targetSpec = buildPublicMediaTarget(meta, ext);

  let currentDir =
    extractSafEntryName(rootDir.uri).toLowerCase() === 'imax'
      ? rootDir
      : getOrCreateChildDirectory(rootDir, 'imax');

  for (const folder of targetSpec.folders) {
    if (signal?.aborted) {
      throw new Error('Download cancelled.');
    }
    currentDir = getOrCreateChildDirectory(currentDir, folder);
  }

  let destFile = replaceChildFile(currentDir, targetSpec.fileName, mimeType);
  const totalBytes = sourceFiles.reduce((sum, f) => sum + (f.size || 0), 0);
  let writtenBytes = 0;
  let lastEmitAt = 0;

  if (isNativeFileCopyAvailable()) {
    const copyId = `export_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
    try {
      const nativeWritten = await copyUrisToDestinationNative({
        copyId,
        sourceUris: sourceFiles.map((f) => f.uri),
        destUri: destFile.uri,
        append: false,
        signal,
        onProgress: (ev) => {
          onProgress?.(
            Math.min(99, ev.percent),
            ev.writtenBytes,
            ev.totalBytes || totalBytes
          );
        },
      });
      onProgress?.(100, nativeWritten, totalBytes || nativeWritten);
      return {
        publicUri: destFile.uri,
        displayPath: targetSpec.displayPath,
        bytesWritten: nativeWritten,
      };
    } catch (nativeErr) {
      if (signal?.aborted) {
        try {
          destFile.delete();
        } catch {
          // Ignore partial delete error
        }
        throw nativeErr;
      }
      // Replace any partial SAF file before falling back to JS FileHandle copy
      destFile = replaceChildFile(currentDir, targetSpec.fileName, mimeType);
    }
  }

  const outHandle = destFile.open(FileMode.WriteOnly);
  try {
    for (let i = 0; i < sourceFiles.length; i++) {
      if (signal?.aborted) {
        throw new Error('Download cancelled.');
      }
      const inHandle = sourceFiles[i].open(FileMode.ReadOnly);
      try {
        while (true) {
          if (signal?.aborted) {
            throw new Error('Download cancelled.');
          }
          const chunk = await inHandle.readBytes(STREAM_CHUNK_BYTES);
          if (chunk.length === 0) break;
          await outHandle.writeBytes(chunk);
          writtenBytes += chunk.length;

          const now = Date.now();
          if (now - lastEmitAt >= PROGRESS_THROTTLE_MS) {
            lastEmitAt = now;
            const pct =
              totalBytes > 0
                ? Math.min(99, Math.round((writtenBytes / totalBytes) * 100))
                : Math.min(99, Math.round(((i + 1) / sourceFiles.length) * 100));
            onProgress?.(pct, writtenBytes, totalBytes);
          }
        }
      } finally {
        inHandle.close();
      }
    }
    onProgress?.(100, writtenBytes, totalBytes || writtenBytes);
  } catch (err) {
    try {
      outHandle.close();
    } catch {
      // Ignore close error during cleanup
    }
    try {
      destFile.delete();
    } catch {
      // Ignore partial delete error
    }
    throw err;
  }

  outHandle.close();

  return {
    publicUri: destFile.uri,
    displayPath: targetSpec.displayPath,
    bytesWritten: writtenBytes,
  };
}

/**
 * Best-effort deletion of a file exported to the user-visible SAF folder.
 */
export function deletePublicFileBestEffort(publicUri?: string): void {
  if (!publicUri) return;
  try {
    const file = new File(publicUri);
    if (file.exists) {
      file.delete();
    }
  } catch {
    // Ignore permission loss or missing file
  }
}
