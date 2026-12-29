import { SendRefusedError } from '@heynixie/kernel';
import { z } from 'zod';
import { SHEETS_ORIGIN } from '../constants.ts';
import type { GoogleLine } from '../sends/types.ts';
import { toRefusedError } from '../wire/to-refused-error.ts';
import { sheetValues } from './sheet-values.ts';
import { toSpreadsheetURL } from './to-spreadsheet-url.ts';

interface Selection {
  readonly range?: string | undefined;
  readonly sheet?: string | undefined;
}

const sheet = z.object({ properties: z.object({ title: z.string() }) });
const metadata = z.object({ sheets: z.tuple([sheet]).rest(sheet) });

export async function readSheetValues(
  line: Pick<GoogleLine, 'ask'>,
  googleID: string,
  selection: Selection,
) {
  const url = toSpreadsheetURL(googleID);

  const reply = await line.ask({ url, query: { fields: 'sheets(properties(title))' } });

  if (reply.kind === 'refused') {
    throw toRefusedError(reply, SHEETS_ORIGIN);
  }

  const found = metadata.safeParse(reply.body);

  if (!found.success) {
    throw new SendRefusedError('Google answered with no sheet titles that nixie can read.', {
      changed: 'nothing',
    });
  }

  const sheets = found.data.sheets.map((entry) => entry.properties.title);
  const range = pickRange(selection, found.data.sheets[0].properties.title);

  const values = await line.ask({
    url: `${url}/values/${encodeURIComponent(range)}`,
    query: { majorDimension: 'ROWS', valueRenderOption: 'FORMATTED_VALUE' },
  });

  if (values.kind === 'refused') {
    throw toRefusedError(values, SHEETS_ORIGIN);
  }

  const cells = sheetValues.safeParse(values.body);

  if (!cells.success) {
    throw new SendRefusedError('Google answered with no cell values that nixie can read.', {
      changed: 'nothing',
    });
  }

  return { sheets, cells: cells.data };
}

function pickRange(selection: Selection, firstTitle: string): string {
  if (selection.sheet === undefined && selection.range !== undefined) {
    return selection.range;
  }

  const title = selection.sheet ?? firstTitle;
  const quoted = `'${title.replaceAll("'", "''")}'`;

  return selection.range === undefined ? quoted : `${quoted}!${selection.range}`;
}
