import { done, field } from '@heynixie/kernel';
import { z } from 'zod';
import { APIS_ORIGIN, SHEETS_ORIGIN } from '../constants.ts';
import { accountIDInput } from '../sends/account-id-input.ts';
import { buildGoogleRead } from '../sends/build-google-read.ts';
import type { ServiceDeps } from '../sends/types.ts';
import { accountIDSchema } from '../state/account-id-schema.ts';
import { checkSheetOrDoc } from './check-sheet-or-doc.ts';
import { SHEET_TYPE } from './constants.ts';
import { fileIDInput } from './file-id-input.ts';
import { fileID } from './file-id.ts';
import { parseFileFacts } from './parse-file-facts.ts';
import { readFile } from './read-file.ts';
import { readSheetValues } from './read-sheet-values.ts';
import { sheetValues } from './sheet-values.ts';
import type { DriveFile } from './types.ts';
import { writeSeenFile } from './write-seen-file.ts';

const input = z.strictObject({
  accountID: accountIDInput,
  fileID: fileIDInput,
  sheet: z
    .string()
    .min(1)
    .exactOptional()
    .describe(
      'The exact title of a sheet to read. Leave it out when the range already names a sheet.',
    ),
  range: z
    .string()
    .min(1)
    .exactOptional()
    .describe(
      'An A1 range, such as B2:D8 or A2:A. If you leave out sheet, you can include its title here, as in Inventory!B2:D8. Leave out range to read the whole sheet.',
    ),
});

const output = z.object({
  accountID: accountIDSchema,
  fileID,
  sheets: z.array(field.outsideText()),
  range: sheetValues.shape.range,
  rows: sheetValues.shape.values,
});

interface FoundSheet {
  readonly file: DriveFile;
  readonly sheets: string[];
  readonly cells: z.output<typeof sheetValues>;
}

export function buildDriveReadSheet(deps: ServiceDeps) {
  return buildGoogleRead<z.output<typeof input>, z.output<typeof output>, FoundSheet>(deps, {
    toolName: 'drive_read_sheet',
    description:
      'Reads any sheet or range of a Google Sheet and lists its sheet titles. When you give neither a sheet nor a range, it reads the first sheet. Rows contain the displayed values, with trailing empty cells and rows omitted.',
    input,
    output,
    permission: 'drive',
    contacts: [APIS_ORIGIN, SHEETS_ORIGIN],
    pickItemID: (askedInput) => askedInput.fileID,
    describe: (_input, item) => ({
      sentence: 'Read a Google Sheet',
      fields: item === null ? [] : [{ label: 'File', value: parseFileFacts(item).facts.name }],
    }),
    read: async (asked, line) => {
      const file = await readFile(line, parseFileFacts(asked.item).googleID);

      checkSheetOrDoc(file, SHEET_TYPE);

      return { file, ...(await readSheetValues(line, file.googleID, asked.input)) };
    },
    record: async (tx, asked, found) =>
      done({
        accountID: asked.accountID,
        fileID: await writeSeenFile(tx, asked.accountID, found.file),
        sheets: found.sheets,
        range: found.cells.range,
        rows: found.cells.values,
      }),
  });
}
