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
      responses: [
        {
          updatedRange: 'Orders!A2:C2',
          updatedData: { range: 'Orders!A2:C2', values: [['3/14', 'Basil', '12']] },
        },
      ],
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
        updatedRange: 'Orders!A5:C5',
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

test('it reports only the updated range when Google returns a larger range of displayed values', async () => {
  const ctx = await startDriveHost();
  const file = await ctx.showFile({ mimeType: 'application/vnd.google-apps.spreadsheet' });

  const url = `https://sheets.googleapis.com/v4/spreadsheets/${file.id}/values:batchUpdate`;

  ctx.google.answers.set(url, () =>
    Response.json({
      responses: [
        {
          updatedRange: "'Market orders'!B3",
          updatedData: {
            range: "'Market orders'!A2:C4",
            values: [['Note', 'Tongs', '$4.00'], ['Pickup', '$12.50', 'Invoice'], ['Receipt']],
          },
        },
      ],
    }),
  );

  const result = await ctx.act('google.drive-edit-sheet', {
    fileID: file.fileID,
    range: "'Market orders'!A2:C4",
    rows: [[null], [null, 12.5]],
  });

  expect(result).toMatchObject({
    kind: 'done',
    value: {
      accountID: ctx.accountID,
      fileID: file.fileID,
      range: "'Market orders'!B3",
      rows: [['$12.50']],
    },
  });

  expect(ctx.google.requests.filter((request) => request.address === url)).toHaveLength(1);
});

test('it appends to the selected table and shifts a later table down in the stand-in', async () => {
  const ctx = await startDriveHost();

  const file = await ctx.showFile({
    mimeType: 'application/vnd.google-apps.spreadsheet',
    sheets: {
      Orders: [
        ['Item', 'Quantity', 'Finish'],
        ['Trays', 2, 'Glazed'],
        [],
        ['', 'Delivery', 'Day'],
        ['', '', 'Friday', 'Loading bay'],
        ['', 'Pickup', 'Monday', 'Side door'],
      ],
    },
  });

  const result = await ctx.act('google.drive-edit-sheet', {
    fileID: file.fileID,
    range: 'Orders!A1',
    rows: [['Vases']],
    append: true,
  });

  expect({
    result,
    sheets: ctx.getFile(file.id).sheets,
  }).toStrictEqual({
    result: {
      kind: 'done',
      actionID: expect.any(String),
      changed: 'Vases\nOrders!A1',
      sources: [
        { type: 'google.account', id: ctx.accountID },
        { type: 'google.file', id: expect.any(String) },
      ],
      value: {
        accountID: ctx.accountID,
        fileID: file.fileID,
        range: "'Orders'!A3:A3",
        rows: [['Vases']],
      },
    },
    sheets: {
      Orders: [
        ['Item', 'Quantity', 'Finish'],
        ['Trays', 2, 'Glazed'],
        ['Vases'],
        [],
        ['', 'Delivery', 'Day'],
        ['', '', 'Friday', 'Loading bay'],
        ['', 'Pickup', 'Monday', 'Side door'],
      ],
    },
  });
});

test('it asks whether an append landed when Google goes silent and sends no second append', async () => {
  const ctx = await startDriveHost();
  const file = await ctx.showFile({ mimeType: 'application/vnd.google-apps.spreadsheet' });

  const url = `https://sheets.googleapis.com/v4/spreadsheets/${file.id}/values/Orders!A%3AA:append`;

  ctx.google.answers.set(url, () =>
    Response.json({
      updates: {
        updatedRange: 'Orders!A5',
        updatedData: { range: 'Orders!A5', values: [['Seed trays']] },
      },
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
