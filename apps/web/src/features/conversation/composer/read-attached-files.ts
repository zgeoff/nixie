import { PICTURE_LIMITS, RECORDING_LIMITS } from './constants.ts';
import { pickFileKind } from './pick-file-kind.ts';
import { readSupportedRecording } from './read-supported-recording.ts';
import type { AttachedFile } from './types.ts';

export interface AttachRequest {
  readonly picked: readonly File[];

  // what the message holds already
  readonly attached: readonly AttachedFile[];

  // whether anything can listen to a recording
  readonly canListen: boolean;

  // throws for a picture that the browser can't open
  readonly readPicture: (file: File) => Promise<File>;

  // throws for a recording that the browser can't decode
  readonly readRecording: (file: File) => Promise<File>;
}

export interface Attached {
  readonly files: readonly AttachedFile[];

  // why each kind of file was left out
  readonly notices: readonly string[];
}

const unreadNotice = 'This browser could not open a picture, so it was left out.';
const unreadRecordingNotice = 'This browser could not open a recording, so it was left out.';
const bigPictureNotice = 'A picture can be up to 25 MB.';
const picturesNotice = 'A message takes up to 4 pictures.';
const picturesOnlyNotice = 'A message takes pictures only, so a file was left out.';
const bothNotice = 'A message takes pictures and recordings only, so a file was left out.';

// The files of a pick, a paste or a drop that the message has room for, each opened once. One that
// doesn't open leaves its place to the next one.
export async function readAttachedFiles(request: AttachRequest): Promise<Attached> {
  const files: AttachedFile[] = [];

  const notices = new Set<string>();

  const unknownNotice = request.canListen ? bothNotice : picturesOnlyNotice;

  const countLeft = (kind: AttachedFile['kind'], limit: number): number =>
    limit - [...request.attached, ...files].filter((file) => file.kind === kind).length;

  for (const file of request.picked) {
    const kind = pickFileKind(file);

    if (kind === null) {
      notices.add(unknownNotice);
    } else if (kind === 'recording') {
      const notice = pickRecordingNotice(
        file,
        request.canListen,
        countLeft('recording', RECORDING_LIMITS.count),
      );

      const read =
        notice === null
          ? await readOrNull(file, async (picked) => {
              const opened = await request.readRecording(picked);

              return readSupportedRecording(opened);
            })
          : null;

      if (read === null) {
        notices.add(notice ?? unreadRecordingNotice);
      } else {
        files.push({ id: crypto.randomUUID(), kind, file: read });
      }
    } else if (countLeft('picture', PICTURE_LIMITS.count) <= 0) {
      notices.add(picturesNotice);
    } else {
      const read = await readOrNull(file, request.readPicture);

      if (read === null) {
        notices.add(unreadNotice);
      } else if (read.size > PICTURE_LIMITS.bytes) {
        notices.add(bigPictureNotice);
      } else {
        files.push({ id: crypto.randomUUID(), kind, file: read });
      }
    }
  }

  return { files, notices: [...notices] };
}

const bigRecordingNotice = 'A recording can be up to 50 MB.';
const recordingsNotice = 'A message takes 1 recording.';
const deafNotice = 'Nothing here can listen to a recording, so it was left out.';

function pickRecordingNotice(file: File, canListen: boolean, left: number): string | null {
  if (!canListen) {
    return deafNotice;
  }

  if (file.size > RECORDING_LIMITS.bytes) {
    return bigRecordingNotice;
  }

  return left <= 0 ? recordingsNotice : null;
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
