import { FILE_MAX_BYTES, PICTURE_LIMITS, RECORDING_LIMITS } from './constants.ts';
import { pickFileKind } from './pick-file-kind.ts';
import { readSupportedRecording } from './read-supported-recording.ts';
import type { AttachedFile } from './types.ts';

export interface AttachRequest {
  readonly picked: readonly File[];

  // what the message holds already
  readonly attached: readonly AttachedFile[];

  // throws for a picture that the browser can't open
  readonly readPicture: (file: File) => Promise<File>;
}

export interface Attached {
  readonly files: readonly AttachedFile[];

  // why each kind of file was left out
  readonly notices: readonly string[];
}

const unreadNotice = 'This browser could not open a picture, so it was left out.';
const bigPictureNotice = 'A picture can be up to 25 MB.';
const picturesNotice = 'A message takes up to 4 pictures.';
const bigFileNotice = 'A file can be up to 50 MB.';
const bigRecordingNotice = 'A recording can be up to 50 MB.';
const recordingsNotice = 'A message takes 1 recording.';

// Two drafts can join when an inbox link opens, even if each pick fit on its own.
export function describeAttachmentLimits(files: readonly AttachedFile[]): string[] {
  const notices: string[] = [];

  if (files.filter((file) => file.kind === 'picture').length > PICTURE_LIMITS.count) {
    notices.push(picturesNotice);
  }

  if (files.filter((file) => file.kind === 'recording').length > RECORDING_LIMITS.count) {
    notices.push(recordingsNotice);
  }

  return notices;
}

// The files of a pick, a paste or a drop that the message has room for, each opened once. One that
// doesn't open leaves its place to the next one.
export async function readAttachedFiles(request: AttachRequest): Promise<Attached> {
  const files: AttachedFile[] = [];

  const notices = new Set<string>();

  const countLeft = (kind: AttachedFile['kind'], limit: number): number =>
    limit - [...request.attached, ...files].filter((file) => file.kind === kind).length;

  for (const picked of request.picked) {
    const pickedKind = pickFileKind(picked);

    if (pickedKind === 'picture') {
      if (countLeft('picture', PICTURE_LIMITS.count) <= 0) {
        notices.add(picturesNotice);
        continue;
      }

      const read = await readOrNull(picked, request.readPicture);

      if (read === null) {
        notices.add(unreadNotice);
      } else if (read.size > PICTURE_LIMITS.bytes) {
        notices.add(bigPictureNotice);
      } else {
        files.push({ id: crypto.randomUUID(), kind: 'picture', file: read });
      }

      continue;
    }

    if (picked.size > FILE_MAX_BYTES) {
      const notice = pickedKind === 'recording' ? bigRecordingNotice : bigFileNotice;

      notices.add(notice);
      continue;
    }

    const normalized = await readOrNull(picked, readSupportedRecording);

    const file = normalized ?? picked;
    const kind = pickFileKind(file);

    if (kind === 'recording' && countLeft('recording', RECORDING_LIMITS.count) <= 0) {
      notices.add(recordingsNotice);
    } else {
      files.push({ id: crypto.randomUUID(), kind, file });
    }
  }

  return { files, notices: [...notices] };
}

async function readOrNull(
  file: File,
  readInBrowser: AttachRequest['readPicture'],
): Promise<File | null> {
  try {
    return await readInBrowser(file);
  } catch {
    return null;
  }
}
