import { expect, test } from 'bun:test';
import { startDriveHost } from '../test-utils/drive/start-drive-host.ts';

async function setupTest() {
  const host = await startDriveHost();

  return { ...host, change: (input: object) => host.act('google.drive-change', input) };
}

test('it replaces the whole content of a Google Doc with Markdown, and keeps its name', async () => {
  const ctx = await setupTest();

  const file = await ctx.showFile({
    name: 'Trip plan',
    mimeType: 'application/vnd.google-apps.document',
    text: 'old',
  });

  const changed = await ctx.change({ fileID: file.fileID, text: '# New' });

  expect(changed).toMatchObject({
    kind: 'done',
    value: {
      accountID: ctx.accountID,
      fileID: file.fileID,
      link: `https://drive.google.com/file/d/${file.id}/view`,
      note: null,
    },
  });

  expect(ctx.getFile(file.id)).toMatchObject({
    name: 'Trip plan',
    mimeType: 'application/vnd.google-apps.document',
    appProperties: { nixie: expect.stringMatching(/^[0-9a-f]{16}$/u) },
  });

  expect(ctx.readText(file.id)).toBe('# New');
  expect(ctx.google.requests.at(-1)?.body).toContain('Content-Type: text/markdown');

  expect(ctx.impacts.at(-1)).toStrictEqual({
    effects: ['google.drive-change'],
    reaches: [],
    undoable: true,
  });
});

test('it renames the file when it gets a name', async () => {
  const ctx = await setupTest();
  const file = await ctx.showFile();

  await ctx.change({ fileID: file.fileID, name: 'Notes 2', text: 'new' });

  expect(ctx.getFile(file.id).name).toBe('Notes 2');
});

test('it keeps the name of the file when the new name is null, and shows none on the card', async () => {
  const ctx = await setupTest();
  const file = await ctx.showFile({ name: 'Trip plan' });

  ctx.asks.add('google.drive-change');

  await ctx.change({ fileID: file.fileID, name: null, text: 'new' });

  const [card] = await ctx.readCards();

  await ctx.approve([]);

  expect(JSON.stringify(card?.description)).not.toContain('New name');
  expect(ctx.getFile(file.id).name).toBe('Trip plan');
  expect(ctx.readText(file.id)).toBe('new');
});

test('it gives your rules a null name as one that is left out', async () => {
  const ctx = await setupTest();
  const file = await ctx.showFile();

  const judged = new Map<string, unknown>();

  ctx.rules.rule = (asked) => {
    judged.set(asked.operation, asked.input);

    return 'allow';
  };

  await ctx.change({ fileID: file.fileID, name: null, text: 'new' });

  expect(judged.get('google.drive-change')).toStrictEqual({ fileID: file.fileID, text: 'new' });
});

test('it keeps the marks of the latest changes, as many as Google takes', async () => {
  const ctx = await setupTest();

  const marks = ['1', '2', '3', '4', '5', '6', '7'].map((digit) => digit.repeat(16));

  const file = await ctx.showFile({ appProperties: { nixie: marks.join(','), other: 'stays' } });
  const changed = await ctx.change({ fileID: file.fileID, text: 'new' });

  const properties = ctx.getFile(file.id).appProperties;

  expect(changed.kind).toBe('done');
  expect(properties['nixie']?.split(',')).toStrictEqual([...marks.slice(1), expect.any(String)]);
  expect(properties['other']).toBe('stays');
});

test.each([
  { title: 'a Doc shared with someone', sharing: { isShared: true } },
  { title: 'a Doc in a shared drive', sharing: { driveID: 'club' } },
])('it asks before replacing $title under a rule that asks', async (row) => {
  const ctx = await setupTest();

  const file = await ctx.showFile({
    name: 'Workshop schedule',
    mimeType: 'application/vnd.google-apps.document',
    text: 'Morning session',
    ...row.sharing,
  });

  ctx.rules.rule = (input) =>
    input.effects.includes('google.drive-change-shared') ? 'ask' : 'allow';

  const asked = await ctx.change({ fileID: file.fileID, text: 'Afternoon session' });
  const cards = await ctx.readCards();

  const before = ctx.readText(file.id);
  const writesBefore = ctx.listWrites();

  await ctx.approve();

  expect(asked).toMatchObject({ kind: 'asked' });

  expect(cards).toMatchObject([
    {
      description: {
        value: {
          sentence: 'Replace the content of Workshop schedule',
          fields: expect.arrayContaining([{ label: 'Shared', value: 'Others can read this file' }]),
        },
      },
    },
  ]);

  expect(before).toBe('Morning session');
  expect(writesBefore).toStrictEqual([]);
  expect(ctx.readText(file.id)).toBe('Afternoon session');
  expect(ctx.listWrites()).toStrictEqual([`PATCH /upload/drive/v3/files/${file.id}`]);
  expect(ctx.google.requests.at(-1)?.query.get('supportsAllDrives')).toBe('true');
});

test('it replaces a shared Doc without a card when policy allows the shared effect', async () => {
  const ctx = await setupTest();

  const file = await ctx.showFile({
    mimeType: 'application/vnd.google-apps.document',
    isShared: true,
    text: 'First draft',
  });

  ctx.rules.rule = (input) =>
    input.operation === 'google.drive-change' &&
    !input.effects.includes('google.drive-change-shared')
      ? 'ask'
      : 'allow';

  const changed = await ctx.change({ fileID: file.fileID, text: 'Second draft' });

  const impact = ctx.impacts.at(-1);

  const cards = await ctx.readCards();

  expect(changed).toMatchObject({ kind: 'done', value: { fileID: file.fileID, note: null } });
  expect(cards).toStrictEqual([]);
  expect(ctx.readText(file.id)).toBe('Second draft');

  expect(impact).toStrictEqual({
    effects: ['google.drive-change-shared'],
    reaches: [],
    undoable: true,
  });
});

test.each([
  { title: 'a shared text file', file: { isShared: true }, kind: 'shared-file' },
  { title: 'a text file in a shared drive', file: { driveID: 'club' }, kind: 'shared-file' },
  { title: 'a PDF', file: { mimeType: 'application/pdf' }, kind: 'unwritable-file' },
  {
    title: 'a Sheet',
    file: { mimeType: 'application/vnd.google-apps.spreadsheet' },
    kind: 'unwritable-file',
  },
])('it refuses to change $title, before anyone is asked', async (row) => {
  const ctx = await setupTest();
  const file = await ctx.showFile({ text: 'old', ...row.file });

  ctx.asks.add('google.drive-change');

  const refused = await ctx.change({ fileID: file.fileID, text: 'new' });
  const cards = await ctx.readCards();

  expect(refused).toMatchObject({ kind: 'refused', refusal: { kind: row.kind } });
  expect(cards).toStrictEqual([]);
  expect(ctx.listWrites()).toStrictEqual([]);
});

test.each([
  { title: 'is shared', change: { isShared: true }, reason: 'refresh the file with drive_read' },
  { title: 'goes to the trash', change: { isTrashed: true }, reason: 'in the trash' },
  { title: 'becomes a PDF', change: { mimeType: 'application/pdf' }, reason: 'Google Doc' },
])('it uploads nothing when the file $title after nixie showed it', async (row) => {
  const ctx = await setupTest();

  const file = await ctx.showFile({
    mimeType: 'application/vnd.google-apps.document',
    text: 'old',
  });

  ctx.changeFile(file.id, row.change);

  const refused = await ctx.change({ fileID: file.fileID, text: 'new' });

  expect(refused).toMatchObject({
    kind: 'sent',
    outcome: { kind: 'failed', reason: expect.stringContaining(row.reason) },
  });

  expect(ctx.listWrites()).toStrictEqual([]);
});

test('it refuses a file in the trash before anyone is asked once a read showed it there', async () => {
  const ctx = await setupTest();
  const file = await ctx.showFile();

  ctx.changeFile(file.id, { isTrashed: true });

  await ctx.act('google.drive-read', { fileID: file.fileID });

  const refused = await ctx.change({ fileID: file.fileID, text: 'new' });

  expect(refused).toMatchObject({ kind: 'refused', refusal: { kind: 'trashed-file' } });
});

test('it says that others may see the new text when somebody shares the file during the upload', async () => {
  const ctx = await setupTest();
  const file = await ctx.showFile();

  ctx.runBefore('PATCH', '/upload/', () => {
    ctx.changeFile(file.id, { isShared: true });
  });

  const changed = await ctx.change({ fileID: file.fileID, text: 'new' });

  expect(changed).toMatchObject({
    kind: 'done',
    value: { note: expect.stringContaining('may see the new text') },
  });
});

test('it says that Google no longer has the file', async () => {
  const ctx = await setupTest();
  const file = await ctx.showFile();

  ctx.google.answers.set(`https://www.googleapis.com/drive/v3/files/${file.id}`, () =>
    Response.json({ error: { code: 404, errors: [{ reason: 'notFound' }] } }, { status: 404 }),
  );

  const refused = await ctx.change({ fileID: file.fileID, text: 'new' });

  expect(refused).toMatchObject({
    outcome: { kind: 'failed', reason: 'Google no longer has this file.' },
  });
});

test('it tries again when Google fails to read the file', async () => {
  const ctx = await setupTest();
  const file = await ctx.showFile();

  const failed = { count: 0 };
  const address = `https://www.googleapis.com/drive/v3/files/${file.id}`;

  ctx.google.answers.set(address, () => {
    failed.count += 1;

    ctx.google.answers.delete(address);

    return Response.json({}, { status: 503 });
  });

  const changed = await ctx.actOverTime('google.drive-change', {
    fileID: file.fileID,
    text: 'new',
  });

  expect(changed.result.kind).toBe('done');
  expect(failed.count).toBe(1);
  expect(ctx.listWrites()).toHaveLength(1);
});

test('it shows the new name and the whole new text on a card', async () => {
  const ctx = await setupTest();
  const file = await ctx.showFile();

  ctx.asks.add('google.drive-change');

  await ctx.change({ fileID: file.fileID, name: 'Notes 2', text: 'new' });

  const cards = await ctx.readCards();

  expect(cards).toMatchObject([
    {
      description: {
        value: {
          sentence: 'Replace the content of Notes',
          fields: expect.arrayContaining([
            expect.objectContaining({ label: 'New name', value: 'Notes 2' }),
            expect.objectContaining({ label: 'Text', value: 'new' }),
          ]),
        },
      },
    },
  ]);
});

test('it looks for its mark when the answer of Google is lost, and uploads nothing again', async () => {
  const ctx = await setupTest();
  const file = await ctx.showFile();

  ctx.loseAnswerTo('PATCH');

  await ctx.actOverTime('google.drive-change', { fileID: file.fileID, text: 'new' });
  await ctx.advance(6 * 60_000);

  expect(ctx.listNotices()).toMatchObject([{ kind: 'done', value: { fileID: file.fileID } }]);
  expect(ctx.listWrites()).toHaveLength(1);
});

test('it changes the file again when its mark is not there', async () => {
  const ctx = await setupTest();
  const file = await ctx.showFile({ text: 'old' });

  ctx.loseAnswerTo('PATCH', 'before');

  await ctx.actOverTime('google.drive-change', { fileID: file.fileID, text: 'new' });

  const before = ctx.readText(file.id);

  await ctx.advance(6 * 60_000);
  await ctx.advance(60_000);

  expect(before).toBe('old');
  expect(ctx.listNotices()).toMatchObject([{ kind: 'done' }]);
  expect(ctx.readText(file.id)).toBe('new');
});
