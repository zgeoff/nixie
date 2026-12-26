import { SendRefusedError } from '@heynixie/kernel';
import { z } from 'zod';
import type { GoogleLine } from '../sends/types.ts';
import { toRefusedError } from '../wire/to-refused-error.ts';
import { FOLDER_TYPE } from './constants.ts';
import { readFile } from './read-file.ts';
import { toFileURL } from './to-file-url.ts';

const rootFolder = z.object({ id: z.string().min(1) });
const OUTSIDE = "Google didn't show that the file is in My Drive, so nixie moved nothing.";

// Throws unless the folder is in My Drive. A file can be yours and sit elsewhere, and only its folders,
// one after the other up to the root, show where it is.
export async function checkMyDriveFolder(
  line: Pick<GoogleLine, 'ask'>,
  folder: string,
): Promise<void> {
  const reply = await line.ask({ url: toFileURL('root'), query: { fields: 'id' } });

  if (reply.kind === 'refused') {
    throw toRefusedError(reply);
  }

  const read = rootFolder.safeParse(reply.body);

  if (!read.success) {
    throw new SendRefusedError(OUTSIDE, { changed: 'nothing' });
  }

  const root = read.data.id;

  const passed = new Set<string>();

  let current = folder;

  while (current !== root) {
    if (passed.has(current)) {
      throw new SendRefusedError(OUTSIDE, { changed: 'nothing' });
    }

    passed.add(current);

    const parent = await readFile(line, current);

    const facts = parent.facts;

    if (
      facts.folder === null ||
      facts.mimeType !== FOLDER_TYPE ||
      facts.isTrashed ||
      !facts.isInMyDrive
    ) {
      throw new SendRefusedError(OUTSIDE, { changed: 'nothing' });
    }

    current = facts.folder;
  }
}
