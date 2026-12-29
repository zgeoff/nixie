import { z } from 'zod';
import { SHEETS_ORIGIN } from '../constants.ts';
import type { GoogleLine } from '../sends/types.ts';
import { toRefusedError } from '../wire/to-refused-error.ts';
import { sheetValues } from './sheet-values.ts';
import { toSpreadsheetURL } from './to-spreadsheet-url.ts';

interface SheetWrite {
  readonly googleID: string;
  readonly range: string;
  readonly rows: readonly (readonly (string | number | boolean | null)[])[];
  readonly append?: boolean | undefined;
}

const update = z.object({ updatedData: sheetValues });
const batch = z.object({ responses: z.tuple([update]) }).transform((reply) => reply.responses[0]);
const added = z.object({ updates: update }).transform((reply) => reply.updates);

export async function writeSheetValues(line: Pick<GoogleLine, 'ask'>, plan: SheetWrite) {
  const url = toSpreadsheetURL(plan.googleID);
  const values = { majorDimension: 'ROWS', values: plan.rows };

  const options = {
    valueInputOption: 'USER_ENTERED',
    includeValuesInResponse: true,
    responseValueRenderOption: 'FORMATTED_VALUE',
  };

  const append = plan.append === true;

  const reply = append
    ? await line.ask({
        url: `${url}/values/${encodeURIComponent(plan.range)}:append`,
        method: 'POST',
        query: { ...options, includeValuesInResponse: 'true', insertDataOption: 'INSERT_ROWS' },
        json: values,
      })
    : await line.ask({
        url: `${url}/values:batchUpdate`,
        method: 'POST',
        json: { ...options, data: [{ ...values, range: plan.range }] },
      });

  if (reply.kind === 'refused') {
    throw toRefusedError(reply, SHEETS_ORIGIN);
  }

  const written = (append ? added : batch).safeParse(reply.body);

  if (!written.success) {
    throw new Error('Google did not return the cells from the write.');
  }

  return written.data.updatedData;
}
