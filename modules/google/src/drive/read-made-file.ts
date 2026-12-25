import { z } from 'zod';
import type { ChangeLine } from '../sends/build-google-change.ts';
import { toRefusedError } from '../wire/to-refused-error.ts';
import { FILES_URL, FILE_FIELDS, MADE_KEY } from './constants.ts';
import { parseDriveFile } from './parse-drive-file.ts';
import type { DriveFile } from './types.ts';

const markedPage = z.object({
  files: z.array(z.unknown()).default([]),
  nextPageToken: z.string().optional(),
});

// The file that carries the mark of the action that made it, or null when Google has none. Google can
// answer with an empty page that names a next one, so it reads every page.
export async function readMadeFile(
  line: Pick<ChangeLine, 'ask' | 'mark'>,
): Promise<DriveFile | null> {
  const asked = new Set<string>();

  let next: string | undefined;

  do {
    const reply = await line.ask({
      url: FILES_URL,
      query: {
        // oxlint-disable-next-line id-length -- the name that Google gives the parameter
        q: `appProperties has { key='${MADE_KEY}' and value='${line.mark}' }`,
        fields: `nextPageToken,files(${FILE_FIELDS})`,
        ...(next === undefined ? {} : { pageToken: next }),
      },
    });

    if (reply.kind === 'refused') {
      throw toRefusedError(reply);
    }

    const page = markedPage.parse(reply.body);
    const [found] = page.files;

    if (found !== undefined) {
      const file = parseDriveFile(found);

      if (file === null) {
        throw new Error('Google found the file, and gave none that nixie can read.');
      }

      return file;
    }

    next = page.nextPageToken;

    if (next !== undefined && asked.has(next)) {
      throw new Error('Google named the same page of a list twice.');
    }

    asked.add(next ?? '');
  } while (next !== undefined);

  return null;
}
