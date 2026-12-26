import { expect, test } from 'bun:test';
import { startDriveHost } from '../test-utils/drive/start-drive-host.ts';

async function setupTest() {
  const host = await startDriveHost();

  return {
    ...host,
    create: (input: object = {}) =>
      host.act('google.drive-create', { name: 'Trip plan', text: '# Trip', as: 'text', ...input }),
    listFiles: () => host.drive.listFiles(host.address),
  };
}

test('it makes a Google Doc of Markdown at the top of My Drive, shared with nobody', async () => {
  const ctx = await setupTest();
  const made = await ctx.create({ as: 'google_doc' });

  const [file] = ctx.listFiles();
  const upload = ctx.google.requests.at(-1);

  expect(made).toMatchObject({
    kind: 'done',
    value: {
      accountID: ctx.accountID,
      fileID: expect.any(String),
      link: 'https://drive.google.com/file/d/made-1/view',
    },
  });

  expect(file).toMatchObject({
    name: 'Trip plan',
    mimeType: 'application/vnd.google-apps.document',
    isShared: false,
    appProperties: { nixieMade: expect.stringMatching(/^[0-9a-f]{16}$/u) },
  });

  expect(ctx.readText('made-1')).toBe('# Trip');
  expect(upload?.body).toContain('Content-Type: text/markdown; charset=UTF-8');
  expect(upload?.body).not.toContain('parents');

  expect(ctx.impacts.at(-1)).toStrictEqual({
    effects: ['google.drive-create'],
    reaches: [],
    undoable: true,
  });
});

test('it makes a plain text file with the very text, line breaks and all', async () => {
  const ctx = await setupTest();

  const text = 'Pears\r\n\r\n--nixie\nPlums 🍐\n';

  await ctx.create({ text });

  expect(ctx.listFiles()).toMatchObject([{ mimeType: 'text/plain' }]);
  expect(ctx.readText('made-1')).toBe(text);
});

test('it gives an ID that the other tools take', async () => {
  const ctx = await setupTest();

  await ctx.create();

  const fileID = await ctx.readFileID('Trip plan');
  const changed = await ctx.act('google.drive-change', { fileID, text: 'New' });

  expect(changed).toMatchObject({ kind: 'done', value: { fileID } });
  expect(ctx.readText('made-1')).toBe('New');
});

test('it shows the name and the whole text on a card, both to edit', async () => {
  const ctx = await setupTest();

  ctx.asks.add('google.drive-create');

  await ctx.create({ as: 'google_doc' });

  const cards = await ctx.readCards();

  await ctx.approve([{ path: ['name'], value: 'Our trip' }]);

  expect(cards).toMatchObject([
    {
      description: {
        value: {
          sentence: 'Make the file Trip plan in Google Drive',
          fields: expect.arrayContaining([
            expect.objectContaining({ label: 'Type', value: 'Google Doc' }),
            expect.objectContaining({ label: 'Text', value: '# Trip' }),
          ]),
        },
      },
    },
  ]);

  expect(ctx.listFiles()).toMatchObject([{ name: 'Our trip' }]);
});

test('it finds the file that it made when the answer of Google is lost, and makes no second one', async () => {
  const ctx = await setupTest();

  ctx.loseAnswerTo('POST');

  ctx.drive.settings.emptyPages = 12;

  await ctx.actOverTime('google.drive-create', { name: 'Trip plan', text: '# Trip', as: 'text' });
  await ctx.advance(60_000);

  const early = ctx.listNotices();

  await ctx.advance(4 * 60_000);

  expect(early).toStrictEqual([]);

  expect(ctx.listNotices()).toMatchObject([
    { kind: 'done', value: { fileID: expect.any(String) } },
  ]);

  expect(ctx.listWrites()).toStrictEqual(['POST /upload/drive/v3/files']);
});

test('it makes the file again when Google never heard the first request', async () => {
  const ctx = await setupTest();

  ctx.loseAnswerTo('POST', 'before');

  await ctx.actOverTime('google.drive-create', { name: 'Trip plan', text: '# Trip', as: 'text' });
  await ctx.advance(6 * 60_000);
  await ctx.advance(60_000);

  expect(ctx.listNotices()).toMatchObject([{ kind: 'done' }]);
  expect(ctx.listFiles()).toHaveLength(1);
});

test('it asks when the look for a lost file fails', async () => {
  const ctx = await setupTest();

  ctx.loseAnswerTo('POST');

  await ctx.actOverTime('google.drive-create', { name: 'Trip plan', text: '# Trip', as: 'text' });

  ctx.google.answers.set('https://www.googleapis.com/drive/v3/files', () =>
    Response.json({}, { status: 503 }),
  );

  for (let round = 0; round < 6; round += 1) {
    await ctx.advance(6 * 60_000);
  }

  const cards = await ctx.readCards();

  expect(cards).toHaveLength(1);
  expect(ctx.listFiles()).toHaveLength(1);
});
