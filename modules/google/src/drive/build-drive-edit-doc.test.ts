import { expect, test } from 'bun:test';
import { startDriveHost } from '../test-utils/drive/start-drive-host.ts';

test('it changes a passage in a shared Doc with one batch guarded by the revision it read', async () => {
  const ctx = await startDriveHost();

  const file = await ctx.showFile({
    name: 'Seed orders',
    mimeType: 'application/vnd.google-apps.document',
    isShared: true,
  });

  const url = `https://docs.googleapis.com/v1/documents/${file.id}`;

  ctx.google.answers.set(url, () =>
    Response.json({
      revisionId: 'read-revision',
      tabs: [
        {
          documentTab: {
            body: {
              content: [
                {
                  paragraph: {
                    elements: [
                      { textRun: { content: 'Order seeds ' } },
                      { textRun: { content: 'on Sunday.\n', textStyle: { bold: true } } },
                    ],
                  },
                },
              ],
            },
          },
        },
      ],
    }),
  );

  ctx.google.answers.set(`${url}:batchUpdate`, () =>
    Response.json({ replies: [{ replaceAllText: { occurrencesChanged: 1 } }] }),
  );

  const result = await ctx.act('google.drive-edit-doc', {
    fileID: file.fileID,
    changes: [{ find: 'seeds on Sunday', replace: 'seed trays on Monday' }],
  });

  expect(result).toMatchObject({
    kind: 'done',
    value: { accountID: ctx.accountID, fileID: file.fileID, occurrencesChanged: [1] },
  });

  const [read, write] = ctx.google.requests.filter((request) => request.address.startsWith(url));

  expect(read?.query.get('includeTabsContent')).toBe('true');

  expect(JSON.parse(write?.body ?? 'null')).toStrictEqual({
    writeControl: { requiredRevisionId: 'read-revision' },
    requests: [
      {
        replaceAllText: {
          containsText: { text: 'seeds on Sunday', matchCase: true },
          replaceText: 'seed trays on Monday',
        },
      },
    ],
  });

  expect(ctx.impacts.at(-1)).toStrictEqual({
    effects: ['google.drive-edit-doc'],
    reaches: [],
    undoable: true,
  });
});

test('it leaves a shared Doc alone when a collaborator adds another match before the batch', async () => {
  const ctx = await startDriveHost();

  const file = await ctx.showFile({
    mimeType: 'application/vnd.google-apps.document',
    isShared: true,
    text: 'Basil',
  });

  ctx.runBefore('POST', `/documents/${file.id}:batchUpdate`, () => {
    ctx.changeFile(file.id, { bytes: new TextEncoder().encode('Basil and Basil') });
  });

  const result = await ctx.act('google.drive-edit-doc', {
    fileID: file.fileID,
    changes: [{ find: 'Basil', replace: 'Mint' }],
  });

  expect({ result, text: ctx.readText(file.id) }).toMatchObject({
    result: { kind: 'sent', outcome: { kind: 'failed' } },
    text: 'Basil and Basil',
  });
});

test('it leaves a shared Doc alone when a collaborator removes a match before an all-matches batch', async () => {
  const ctx = await startDriveHost();

  const file = await ctx.showFile({
    mimeType: 'application/vnd.google-apps.document',
    isShared: true,
    text: 'Basil and Thyme',
  });

  ctx.runBefore('POST', `/documents/${file.id}:batchUpdate`, () => {
    ctx.changeFile(file.id, { bytes: new TextEncoder().encode('Basil') });
  });

  const result = await ctx.act('google.drive-edit-doc', {
    fileID: file.fileID,
    changes: [
      { find: 'Basil', replace: 'Mint', all: true },
      { find: 'Thyme', replace: 'Sage', all: true },
    ],
  });

  expect({ result, text: ctx.readText(file.id) }).toMatchObject({
    result: { kind: 'sent', outcome: { kind: 'failed' } },
    text: 'Basil',
  });
});

test.each([
  { find: '**Marigold**', reason: 'no match' },
  { find: 'Marigold', reason: 'several matches' },
])('it sends no write when one passage has $reason', async (row) => {
  const ctx = await startDriveHost();
  const file = await ctx.showFile({ mimeType: 'application/vnd.google-apps.document' });

  const url = `https://docs.googleapis.com/v1/documents/${file.id}`;

  ctx.google.answers.set(url, () =>
    Response.json({
      tabs: [
        {
          documentTab: {
            body: {
              content: [{ paragraph: { elements: [{ textRun: { content: 'Marigold\n' } }] } }],
            },
          },
          childTabs: [
            {
              documentTab: {
                body: {
                  content: [
                    {
                      table: {
                        tableRows: [
                          {
                            tableCells: [
                              {
                                content: [
                                  {
                                    paragraph: {
                                      elements: [{ textRun: { content: 'Marigold\n' } }],
                                    },
                                  },
                                ],
                              },
                            ],
                          },
                        ],
                      },
                    },
                  ],
                },
              },
            },
          ],
        },
      ],
    }),
  );

  const result = await ctx.act('google.drive-edit-doc', {
    fileID: file.fileID,
    changes: [{ find: row.find, replace: 'Calendula' }],
  });

  expect(result).toMatchObject({
    kind: 'sent',
    outcome: { kind: 'failed', reason: expect.stringContaining(row.reason) },
  });

  expect(
    ctx.google.requests.filter((request) => request.address === `${url}:batchUpdate`),
  ).toStrictEqual([]);
});

test('it permits all matches and validates each later change against the earlier ones', async () => {
  const ctx = await startDriveHost();
  const file = await ctx.showFile({ mimeType: 'application/vnd.google-apps.document' });

  const url = `https://docs.googleapis.com/v1/documents/${file.id}`;

  ctx.google.answers.set(url, () =>
    Response.json({
      revisionId: 'read-revision',
      tabs: [
        {
          documentTab: {
            body: {
              content: [
                {
                  paragraph: {
                    elements: [{ textRun: { content: 'Basil and Basil\n' } }],
                  },
                },
              ],
            },
          },
        },
      ],
    }),
  );

  ctx.google.answers.set(`${url}:batchUpdate`, () =>
    Response.json({
      replies: [2, 1].map((occurrencesChanged) => ({ replaceAllText: { occurrencesChanged } })),
    }),
  );

  const result = await ctx.act('google.drive-edit-doc', {
    fileID: file.fileID,
    changes: [
      { find: 'Basil', replace: 'Mint', all: true },
      { find: 'Mint and Mint', replace: 'Two mint plants' },
    ],
  });

  expect(result).toMatchObject({
    kind: 'done',
    value: { accountID: ctx.accountID, fileID: file.fileID, occurrencesChanged: [2, 1] },
  });
});
