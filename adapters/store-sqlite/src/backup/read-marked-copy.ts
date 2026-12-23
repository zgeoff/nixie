import { existsSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';
import { readOptionalText } from '@zgeoff/std';
import { z } from 'zod';
import { parseCopyName } from './parse-copy-name.ts';

export interface MarkedCopy {
  readonly folder: string;

  // How many migrations the store had run when it was copied.
  readonly ran: number;
}

// The mark names the copy and the line of history of the store it copied. A restore starts a new
// line, so a mark that a killed restore left names a copy of another store.
const markSchema = z.strictObject({
  version: z.literal(1),
  folder: z.string(),
  lineID: z.string(),
});

// The copy taken by an upgrade that hasn't started well yet, when it is still whole and the store on
// this line of history is the one it was taken from.
export async function readMarkedCopy(
  dataPath: string,
  lineID: string | null,
): Promise<MarkedCopy | null> {
  const mark = `${dataPath}.upgrading`;

  const text = await readOptionalText(mark);

  if (text === undefined || lineID === null) {
    return null;
  }

  const parsed = markSchema.safeParse(parseOptionalJSON(text));

  if (!parsed.success || parsed.data.lineID !== lineID) {
    return null;
  }

  const folder = join(dirname(mark), parsed.data.folder);
  const name = parseCopyName(basename(dataPath), parsed.data.folder);

  return name !== null && existsSync(folder) ? { folder, ran: name.ran } : null;
}

// A mark cut short, or in another shape, names no copy this start can trust.
function parseOptionalJSON(text: string): unknown {
  try {
    const parsed: unknown = JSON.parse(text);

    return parsed;
  } catch {
    return undefined;
  }
}
