import { SendRefusedError } from '@heynixie/kernel';
import type { GoogleLine } from '../sends/types.ts';
import { toRefusedError } from '../wire/to-refused-error.ts';
import { FILE_FIELDS, FILE_GONE } from './constants.ts';
import { parseDriveFile } from './parse-drive-file.ts';
import { toFileURL } from './to-file-url.ts';
import type { DriveFile } from './types.ts';

// The file as Google holds it now, without its words.
export async function readFile(
  line: Pick<GoogleLine, 'ask'>,
  googleID: string,
): Promise<DriveFile> {
  const reply = await line.ask({
    url: toFileURL(googleID),
    query: { fields: FILE_FIELDS, supportsAllDrives: 'true' },
  });

  if (reply.kind === 'refused') {
    throw reply.status === 404
      ? new SendRefusedError(FILE_GONE, { changed: reply.changed })
      : toRefusedError(reply);
  }

  const file = parseDriveFile(reply.body);

  if (file?.googleID !== googleID) {
    throw new SendRefusedError('Google answered with no file that nixie can read.', {
      changed: 'nothing',
    });
  }

  return file;
}
