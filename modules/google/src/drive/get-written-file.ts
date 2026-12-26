import type { AskedReply } from '../wire/make-ask-google.ts';
import { parseDriveFile } from './parse-drive-file.ts';
import type { DriveFile } from './types.ts';

// The file as a write left it. An answer with no file throws an ordinary error, so nixie looks for what
// Google did.
export function getWrittenFile(reply: Extract<AskedReply, { kind: 'ok' }>): DriveFile {
  const file = parseDriveFile(reply.body);

  if (file === null) {
    throw new Error('Google answered a write with no file.');
  }

  return file;
}
