import { expect, test } from 'bun:test';
import { startDriveHost } from '../test-utils/drive/start-drive-host.ts';
import { showResult } from '../test-utils/show-result.ts';

test.each([
  { input: {}, range: "'Beds'", label: 'the first sheet' },
  { input: { range: 'Beds!B2:C4' }, range: 'Beds!B2:C4', label: 'a qualified range' },
  {
    input: { sheet: "Grower's #1", range: 'B2:C4' },
    range: "'Grower''s #1'!B2:C4",
    label: 'a sheet title with punctuation',
  },
])('it reads $label and lists every sheet title', async (row) => {
  const ctx = await startDriveHost();

  const file = await ctx.showFile({
    name: 'Garden plan',
    mimeType: 'application/vnd.google-apps.spreadsheet',
  });

  const url = `https://sheets.googleapis.com/v4/spreadsheets/${file.id}`;

  ctx.google.answers.set(url, () =>
    Response.json({
      sheets: ['Beds', "Grower's #1"].map((title) => ({ properties: { title } })),
    }),
  );

  const valuesURL = `${url}/values/${encodeURIComponent(row.range)}`;

  ctx.google.answers.set(valuesURL, () =>
    Response.json({
      range: row.range,
      values: [['Seed trays', '$18.50'], ['Basil [L1]']],
    }),
  );

  const result = await ctx.act('google.drive-read-sheet', { fileID: file.fileID, ...row.input });

  expect(result).toMatchObject({
    kind: 'done',
    value: {
      accountID: ctx.accountID,
      fileID: file.fileID,
      sheets: ['Beds', "Grower's #1"],
      range: row.range,
      rows: [['Seed trays', '$18.50'], ['Basil [L1]']],
    },
  });

  const read = ctx.google.requests.find((request) => request.address === valuesURL);

  const words = await showResult(ctx, 'google.drive-read-sheet', result);

  expect(read?.query.get('valueRenderOption')).toBe('FORMATTED_VALUE');
  expect(words).toContain('<tool-result source="untrusted" field="rows.1.0"');
});

test('it returns no rows when Google omits the values of an empty range', async () => {
  const ctx = await startDriveHost();
  const file = await ctx.showFile({ mimeType: 'application/vnd.google-apps.spreadsheet' });

  const url = `https://sheets.googleapis.com/v4/spreadsheets/${file.id}`;

  ctx.google.answers.set(url, () => Response.json({ sheets: [{ properties: { title: 'Beds' } }] }));
  ctx.google.answers.set(`${url}/values/'Beds'`, () => Response.json({ range: 'Beds!A1:Z1000' }));

  const result = await ctx.act('google.drive-read-sheet', { fileID: file.fileID });

  expect(result).toMatchObject({
    kind: 'done',
    value: {
      accountID: ctx.accountID,
      fileID: file.fileID,
      sheets: ['Beds'],
      range: 'Beds!A1:Z1000',
      rows: [],
    },
  });
});
