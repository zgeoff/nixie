import { z } from 'zod';
import { buildFailure } from '../build-failure.ts';
import type { StandInAnswer, StandInRequest } from '../types.ts';
import { pickSheetRange } from './pick-sheet-range.ts';
import type { StandInCell, StandInDrive, StandInSheets } from './types.ts';

const SPREADSHEETS = 'https://sheets.googleapis.com/v4/spreadsheets/';
const spreadsheetType = 'application/vnd.google-apps.spreadsheet';

export function answerSheets(drive: StandInDrive, request: StandInRequest): StandInAnswer | null {
  if (!request.address.startsWith(SPREADSHEETS)) {
    return null;
  }

  const [encodedID = '', resource, encodedRange = ''] = request.address
    .slice(SPREADSHEETS.length)
    .split('/');

  const fileID = decodeURIComponent(encodedID);
  const account = request.account ?? '';

  return {
    permission: 'drive',
    answer: () => {
      const file = drive.listFiles(account).find((one) => one.id === fileID);

      if (file?.mimeType !== spreadsheetType || file.isTrashed) {
        return buildFailure(404, 'notFound');
      }

      const sheets = file.sheets ?? { Sheet1: [] };
      const titles = Object.keys(sheets);

      if (request.method === 'GET' && resource === undefined) {
        return Response.json({
          spreadsheetId: fileID,
          sheets: titles.map((title) => ({ properties: { title } })),
        });
      }

      if (request.method === 'GET' && resource === 'values') {
        return readValues(sheets, decodeURIComponent(encodedRange));
      }

      const append = resource === 'values' && encodedRange.endsWith(':append');

      if (request.method !== 'POST' || (!append && resource !== 'values:batchUpdate')) {
        return buildFailure(404, 'notFound');
      }

      const appendRange = append
        ? decodeURIComponent(encodedRange.slice(0, -':append'.length))
        : null;

      const updated = writeValues(sheets, request, appendRange);

      if (updated === null) {
        return buildFailure(400, 'badRequest');
      }

      drive.change(account, fileID, { sheets: updated.sheets });

      const result = append
        ? { spreadsheetId: fileID, updates: updated.responses[0] }
        : { spreadsheetId: fileID, responses: updated.responses };

      return Response.json(result);
    },
  };
}

function readValues(sheets: StandInSheets, a1: string): Response {
  const range = pickSheetRange(Object.keys(sheets), a1);

  if (range === null) {
    return buildFailure(400, 'badRequest');
  }

  const endRow = range.lastRow === undefined ? undefined : range.lastRow + 1;
  const endColumn = range.lastColumn === undefined ? undefined : range.lastColumn + 1;

  const rows = (sheets[range.title] ?? [])
    .slice(range.firstRow, endRow)
    .map((row) => row.slice(range.firstColumn, endColumn));

  return Response.json({ range: a1, majorDimension: 'ROWS', values: rows });
}

function writeValues(sheets: StandInSheets, request: StandInRequest, appendRange: string | null) {
  const changes = readChanges(request, appendRange);

  if (changes === null) {
    return null;
  }

  const updated = { ...sheets };
  const responses = [];

  for (const change of changes) {
    const range = pickSheetRange(Object.keys(updated), change.range);

    if (range === null) {
      return null;
    }

    const before = updated[range.title] ?? [];
    const rows = before.map((row) => [...row]);
    const start = appendRange === null ? range : pickAppendStart(before, range);
    const firstRow = start.firstRow;
    const firstColumn = start.firstColumn;
    const lastRow = firstRow + change.values.length - 1;
    const lastColumn = firstColumn + Math.max(1, ...change.values.map((row) => row.length)) - 1;

    if (
      appendRange === null &&
      ((range.lastRow !== undefined && lastRow > range.lastRow) ||
        (range.lastColumn !== undefined && lastColumn > range.lastColumn))
    ) {
      return null;
    }

    if (appendRange !== null) {
      rows.splice(firstRow, 0, ...change.values.map(() => []));
    }

    for (const [offset, valuesInRow] of change.values.entries()) {
      const rowIndex = firstRow + offset;

      while (rows.length <= rowIndex) {
        rows.push([]);
      }

      rows[rowIndex] = replaceCells(rows[rowIndex] ?? [], firstColumn, valuesInRow);
    }

    updated[range.title] = rows;

    const updatedRange = `'${range.title.replaceAll("'", "''")}'!${columnName(firstColumn)}${firstRow + 1}:${columnName(lastColumn)}${lastRow + 1}`;

    responses.push({
      updatedRange,
      updatedData: {
        range: updatedRange,
        majorDimension: 'ROWS',
        values: rows
          .slice(firstRow, lastRow + 1)
          .map((row) => row.slice(firstColumn, lastColumn + 1)),
      },
    });
  }

  return { sheets: updated, responses };
}

const cell = z.union([z.string(), z.number(), z.boolean(), z.null()]);
const values = z.array(z.array(cell));
const rangeValues = z.object({ range: z.string(), values });

const updateBody = z.object({
  valueInputOption: z.literal('USER_ENTERED'),
  includeValuesInResponse: z.literal(true),
  data: z.array(rangeValues),
});

const appendBody = z.object({ values });

function readChanges(request: StandInRequest, appendRange: string | null) {
  const body: unknown = JSON.parse(request.body);

  if (appendRange === null) {
    const parsed = updateBody.safeParse(body);

    return parsed.success ? parsed.data.data : null;
  }

  const parsed = appendBody.safeParse(body);

  return parsed.success &&
    request.query.get('valueInputOption') === 'USER_ENTERED' &&
    request.query.get('insertDataOption') === 'INSERT_ROWS' &&
    request.query.get('includeValuesInResponse') === 'true'
    ? [{ range: appendRange, values: parsed.data.values }]
    : null;
}

function pickAppendStart(
  rows: readonly (readonly StandInCell[])[],
  range: NonNullable<ReturnType<typeof pickSheetRange>>,
) {
  const tables: { firstRow: number; firstColumn: number; lastRow: number; lastColumn: number }[] =
    [];

  for (const [rowIndex, row] of rows.entries()) {
    const firstColumn = row.findIndex((value) => hasCell(value));

    if (firstColumn === -1) {
      continue;
    }

    const lastColumn = row.findLastIndex((value) => hasCell(value));
    const previous = tables.at(-1);

    const joinsPrevious =
      previous !== undefined &&
      previous.lastRow + 1 === rowIndex &&
      firstColumn <= previous.lastColumn &&
      lastColumn >= previous.firstColumn;

    if (joinsPrevious) {
      previous.lastRow = rowIndex;
      previous.firstColumn = Math.min(previous.firstColumn, firstColumn);
      previous.lastColumn = Math.max(previous.lastColumn, lastColumn);
    } else {
      tables.push({ firstRow: rowIndex, firstColumn, lastRow: rowIndex, lastColumn });
    }
  }

  const table = tables.findLast(
    (candidate) =>
      candidate.lastRow >= range.firstRow &&
      candidate.lastColumn >= range.firstColumn &&
      candidate.firstRow <= (range.lastRow ?? Infinity) &&
      candidate.firstColumn <= (range.lastColumn ?? Infinity),
  );

  return table === undefined
    ? { firstRow: range.firstRow, firstColumn: range.firstColumn }
    : { firstRow: table.lastRow + 1, firstColumn: table.firstColumn };
}

function hasCell(value: StandInCell): boolean {
  return value !== '' && value !== null;
}

function replaceCells(row: StandInCell[], firstColumn: number, cells: readonly StandInCell[]) {
  for (const [index, value] of cells.entries()) {
    if (value === null) {
      continue;
    }

    const column = firstColumn + index;

    while (row.length < column) {
      row.push('');
    }

    row[column] = value;
  }

  return row;
}

function columnName(index: number): string {
  let name = '';

  for (let position = index + 1; position > 0; position = Math.floor((position - 1) / 26)) {
    name = String.fromCodePoint(65 + ((position - 1) % 26)) + name;
  }

  return name;
}
