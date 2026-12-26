import type { ThreadFileInfo, ThreadFiles, ThreadPicture } from '../../types.ts';

export interface FakeFile {
  readonly name: string;
  readonly mediaType: string;
  readonly bytes: Uint8Array;
  readonly durationMs?: number;

  // What a read of the picture comes to in place of its bytes.
  readonly fails?: 'damaged' | 'unreadable' | 'too-big';

  // Every read of the file throws, or only a read of what it is.
  readonly isLocked?: true;
  readonly isUnnamed?: true;
}

// The files that a thread may open, in memory. Remove one from the map to forget it.
export function buildFakeFiles(files: ReadonlyMap<string, FakeFile>): ThreadFiles {
  return {
    subjectType: 'files.file',
    readInfo: (_threadID, fileID) =>
      files.get(fileID)?.isUnnamed === true
        ? Promise.reject(new Error('the record would not open'))
        : readUnlocked(files, fileID, toInfo),
    readPicture: (_threadID, fileID) => readUnlocked(files, fileID, toPicture),
  };
}

function readUnlocked<T>(
  files: ReadonlyMap<string, FakeFile>,
  fileID: string,
  toRead: (found: FakeFile | undefined) => T,
): Promise<T> {
  const found = files.get(fileID);

  return found?.isLocked === true
    ? Promise.reject(new Error('the file is locked'))
    : Promise.resolve(toRead(found));
}

function toInfo(found: FakeFile | undefined): ThreadFileInfo | null {
  return found === undefined
    ? null
    : {
        name: found.name,
        mediaType: found.mediaType,
        bytes: found.bytes.byteLength,
        durationMs: found.durationMs ?? null,
      };
}

function toPicture(found: FakeFile | undefined): ThreadPicture {
  if (found === undefined) {
    return { kind: 'missing' };
  }

  return found.fails === undefined
    ? { kind: 'picture', mediaType: found.mediaType, bytes: found.bytes }
    : { kind: found.fails };
}
