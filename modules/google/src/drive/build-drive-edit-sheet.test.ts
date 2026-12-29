import { expect, test } from 'bun:test';
import { startDriveHost } from '../test-utils/drive/start-drive-host.ts';

test('it writes cells using Google input rules and returns the formatted response', async () => {
  const ctx = await startDriveHost();

  const file = await ctx.showFile({
    name: 'Supplies',
    mimeType: 'application/vnd.google-apps.spreadsheet',
    isShared: true,
  });

  const url = `https://sheets.googleapis.com/v4/spreadsheets/${file.id}/values:batchUpdate`;

  ctx.google.answers.set(url, () =>
    Response.json({
      responses: [{ updatedData: { range: 'Orders!A2:C2', values: [['3/14', 'Basil', '12']] } }],
    }),
  );

  const result = await ctx.act('google.drive-edit-sheet', {
    fileID: file.fileID,
    range: 'Orders!A2:C2',
    rows: [['3/14', null, '=3*4']],
  });

  expect(result).toMatchObject({
    kind: 'done',
    value: {
      accountID: ctx.accountID,
      fileID: file.fileID,
      range: 'Orders!A2:C2',
      rows: [['3/14', 'Basil', '12']],
    },
  });

  const write = ctx.google.requests.find((request) => request.address === url);

  expect(JSON.parse(write?.body ?? 'null')).toStrictEqual({
    valueInputOption: 'USER_ENTERED',
    includeValuesInResponse: true,
    responseValueRenderOption: 'FORMATTED_VALUE',
    data: [{ majorDimension: 'ROWS', range: 'Orders!A2:C2', values: [['3/14', null, '=3*4']] }],
  });

  expect(ctx.impacts.at(-1)).toStrictEqual({
    effects: ['google.drive-edit-sheet'],
    reaches: [],
    undoable: true,
  });
});

test('it appends rows after the table and returns the resulting range', async () => {
  const ctx = await startDriveHost();
  const file = await ctx.showFile({ mimeType: 'application/vnd.google-apps.spreadsheet' });

  const url = `https://sheets.googleapis.com/v4/spreadsheets/${file.id}/values/Orders!A%3AC:append`;

  ctx.google.answers.set(url, () =>
    Response.json({
      updates: {
        updatedData: { range: 'Orders!A5:C5', values: [['3/14', 'Seed trays', '$18.50']] },
      },
    }),
  );

  const result = await ctx.act('google.drive-edit-sheet', {
    fileID: file.fileID,
    range: 'Orders!A:C',
    rows: [['3/14', 'Seed trays', 18.5]],
    append: true,
  });

  expect(result).toMatchObject({
    kind: 'done',
    value: {
      accountID: ctx.accountID,
      fileID: file.fileID,
      range: 'Orders!A5:C5',
      rows: [['3/14', 'Seed trays', '$18.50']],
    },
  });

  const write = ctx.google.requests.find((request) => request.address === url);

  expect(Object.fromEntries(write?.query ?? [])).toStrictEqual({
    valueInputOption: 'USER_ENTERED',
    includeValuesInResponse: 'true',
    responseValueRenderOption: 'FORMATTED_VALUE',
    insertDataOption: 'INSERT_ROWS',
  });

  expect(JSON.parse(write?.body ?? 'null')).toStrictEqual({
    majorDimension: 'ROWS',
    values: [['3/14', 'Seed trays', 18.5]],
  });
});

test('it asks whether an append landed when Google goes silent and sends no second append', async () => {
  const ctx = await startDriveHost();
  const file = await ctx.showFile({ mimeType: 'application/vnd.google-apps.spreadsheet' });

  const url = `https://sheets.googleapis.com/v4/spreadsheets/${file.id}/values/Orders!A%3AA:append`;

  ctx.google.answers.set(url, () =>
    Response.json({
      updates: { updatedData: { range: 'Orders!A5', values: [['Seed trays']] } },
    }),
  );

  ctx.loseAnswerTo('POST');

  await ctx.actOverTime('google.drive-edit-sheet', {
    fileID: file.fileID,
    range: 'Orders!A:A',
    rows: [['Seed trays']],
    append: true,
  });

  await ctx.advance(10 * 60_000);

  const cards = await ctx.readCards();

  expect(cards).toHaveLength(1);
  expect(ctx.google.requests.filter((request) => request.address === url)).toHaveLength(1);
});

test.each([
  { changes: { isTrashed: true }, reason: 'in the trash', label: 'moves to the trash' },
  {
    changes: { mimeType: 'application/vnd.google-apps.document' },
    reason: 'drive_edit_doc',
    label: 'becomes a Doc',
  },
])('it requests no Sheets write when the file $label', async (row) => {
  const ctx = await startDriveHost();
  const file = await ctx.showFile({ mimeType: 'application/vnd.google-apps.spreadsheet' });

  ctx.changeFile(file.id, row.changes);

  const result = await ctx.act('google.drive-edit-sheet', {
    fileID: file.fileID,
    range: 'Orders!A2',
    rows: [['Basil']],
  });

  expect(result).toMatchObject({
    kind: 'sent',
    outcome: { kind: 'failed', reason: expect.stringContaining(row.reason) },
  });

  expect(
    ctx.google.requests.filter((request) =>
      request.address.startsWith('https://sheets.googleapis.com'),
    ),
  ).toStrictEqual([]);
});
