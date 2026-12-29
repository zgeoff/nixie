import { z } from 'zod';
import { APIS_ORIGIN, SHEETS_ORIGIN } from '../constants.ts';
import { accountIDInput } from '../sends/account-id-input.ts';
import { buildGoogleChange } from '../sends/build-google-change.ts';
import type { ServiceDeps } from '../sends/types.ts';
import { accountIDSchema } from '../state/account-id-schema.ts';
import { checkSheetOrDoc } from './check-sheet-or-doc.ts';
import { SHEET_TYPE } from './constants.ts';
import { fileIDInput } from './file-id-input.ts';
import { fileID } from './file-id.ts';
import { parseFileFacts } from './parse-file-facts.ts';
import { readFile } from './read-file.ts';
import { sheetValues } from './sheet-values.ts';
import { writeSeenFile } from './write-seen-file.ts';
import { writeSheetValues } from './write-sheet-values.ts';

const EFFECT = 'google.drive-edit-sheet';
const cell = z.union([z.string(), z.number(), z.boolean(), z.null()]);

const fields = {
  range: z
    .string()
    .min(1)
    .describe(
      'The target in A1 notation, such as Inventory!A2:C4. When appending, give the range that holds the table to append to.',
    ),
  rows: z
    .array(z.array(cell).min(1))
    .min(1)
    .describe(
      'The rows of cells to write. Google reads formulas and dates as if you typed them. Use null to leave a cell alone, or an empty string to clear it.',
    ),
  append: z
    .boolean()
    .exactOptional()
    .describe(
      'Set this to true to add rows after the table in the range. Leave it out to write the cells at the given range.',
    ),
};

const input = z.strictObject({ accountID: accountIDInput, fileID: fileIDInput, ...fields });

const output = z.object({
  accountID: accountIDSchema,
  fileID,
  range: sheetValues.shape.range,
  rows: sheetValues.shape.values,
});

const planSchema = z.object({ googleID: z.string(), ...fields });

export function buildDriveEditSheet(deps: ServiceDeps) {
  return buildGoogleChange(deps, {
    toolName: 'drive_edit_sheet',
    description:
      'Writes cells or adds rows in a Google Sheet and leaves the other values alone. It returns the range it wrote and the values as the sheet displays them. To find the sheet titles and read existing values, use drive_read_sheet.',
    input,
    output,
    content: ['rows', 'range'],
    permission: 'drive',
    contacts: [APIS_ORIGIN, SHEETS_ORIGIN],
    effects: [EFFECT],
    pickItemID: (askedInput) => askedInput.fileID,
    planSchema,
    sentence: 'Write values in a Google Sheet',
    planChange: (asked) => {
      const file = parseFileFacts(asked.item);

      return file.facts.isTrashed
        ? { kind: 'refused', refusal: { kind: 'trashed-file' } }
        : {
            kind: 'planned',
            plan: {
              googleID: file.googleID,
              range: asked.input.range,
              rows: asked.input.rows,
              ...(asked.input.append === undefined ? {} : { append: asked.input.append }),
            },
            destinations: [],
            effect: EFFECT,
            undoable: true,
          };
    },
    describe: (asked, planned) => ({
      sentence:
        planned.plan.append === true
          ? `Add rows to ${parseFileFacts(asked.item).facts.name}`
          : `Write cells in ${parseFileFacts(asked.item).facts.name}`,
      fields: [
        { label: 'Range', value: planned.plan.range },
        { label: 'Rows', value: JSON.stringify(planned.plan.rows) },
      ],
      approveLabel: planned.plan.append === true ? 'Add the rows' : 'Write the cells',
    }),
    attempt: async (plan, line) => {
      const file = await readFile(line, plan.googleID);

      checkSheetOrDoc(file, SHEET_TYPE);

      return { file, cells: await writeSheetValues(line, plan) };
    },
    readLanded: 'ask',
    record: async (tx, asked, sent) => ({
      accountID: asked.accountID,
      fileID: await writeSeenFile(tx, asked.accountID, sent.file),
      range: sent.cells.range,
      rows: sent.cells.values,
    }),
  });
}
