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

const update = z.object({ updatedRange: z.string(), updatedData: sheetValues });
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

  return pickUpdatedValues(written.data);
}

function pickUpdatedValues(written: z.output<typeof update>): z.output<typeof sheetValues> {
  const updatedRange = written.updatedRange;
  const updatedData = written.updatedData;

  if (updatedRange === updatedData.range || updatedData.values.length === 0) {
    return { range: updatedRange, values: updatedData.values };
  }

  const applied = parseRangeBounds(updatedRange);
  const returned = parseRangeBounds(updatedData.range);

  if (
    applied.lastRow === undefined ||
    applied.lastColumn === undefined ||
    applied.firstRow < returned.firstRow ||
    applied.firstColumn < returned.firstColumn
  ) {
    throw new Error('Google did not return values for the range it wrote.');
  }

  const firstRow = applied.firstRow - returned.firstRow;
  const lastRow = applied.lastRow - returned.firstRow;
  const firstColumn = applied.firstColumn - returned.firstColumn;
  const lastColumn = applied.lastColumn - returned.firstColumn;

  return {
    range: updatedRange,
    values: updatedData.values
      .slice(firstRow, lastRow + 1)
      .map((row) => row.slice(firstColumn, lastColumn + 1)),
  };
}

function parseRangeBounds(range: string) {
  const cells = range.slice(range.lastIndexOf('!') + 1);

  const startsAndEnds =
    /^(?:\$?(?<startColumn>[A-Z]+))?(?:\$?(?<startRow>\d+))?(?::(?:\$?(?<endColumn>[A-Z]+))?(?:\$?(?<endRow>\d+))?)?$/iu;

  const match = startsAndEnds.exec(cells);

  if (match === null) {
    return { firstRow: 0, firstColumn: 0, lastRow: undefined, lastColumn: undefined };
  }

  const [, startColumn, startRow, endColumn, endRow] = match;
  const firstRow = startRow === undefined ? 0 : Number(startRow) - 1;
  const firstColumn = parseColumn(startColumn) ?? 0;
  const singleCell = !cells.includes(':') && startColumn !== undefined && startRow !== undefined;
  const lastRow = endRow === undefined ? undefined : Number(endRow) - 1;

  return {
    firstRow,
    firstColumn,
    lastRow: singleCell ? firstRow : lastRow,
    lastColumn: singleCell ? firstColumn : parseColumn(endColumn),
  };
}

function parseColumn(letters: string | undefined): number | undefined {
  if (letters === undefined) {
    return undefined;
  }

  let column = 0;

  for (const letter of letters.toUpperCase()) {
    column = column * 26 + (letter.codePointAt(0) ?? 0) - 64;
  }

  return column - 1;
}
