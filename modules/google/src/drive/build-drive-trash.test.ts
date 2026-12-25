import { expect, test } from 'bun:test';
import { ROOT_FOLDER } from '../test-utils/drive/root-folder.ts';
import { startDriveHost } from '../test-utils/drive/start-drive-host.ts';

async function setupTest() {
  const host = await startDriveHost();

  return {
    ...host,
    moveToTrash: (fileID: string) => host.act('google.drive-trash', { fileID }),
  };
}

test('it moves only the file of its card to the trash, and says that nothing undoes it', async () => {
  const ctx = await setupTest();
  const file = await ctx.showFile({ name: 'Seed packets' });
  const other = await ctx.showFile({ name: 'Seed trays' });

  ctx.asks.add('google.drive-trash');

  await ctx.moveToTrash(file.fileID);

  const cards = await ctx.readCards();

  const before = ctx.getFile(file.id).isTrashed;

  await ctx.approve();

  expect(cards).toMatchObject([
    {
      description: {
        value: {
          sentence:
            'Move Seed packets to the trash of Google Drive, which Google empties after 30 days',
          fields: expect.arrayContaining([
            { label: 'Type', value: 'text/plain' },
            { label: 'Folder', value: ROOT_FOLDER },
            { label: 'Version', value: '1' },
            { label: 'Account', value: ctx.address },
          ]),
        },
      },
    },
  ]);

  expect(before).toBeFalse();
  expect(ctx.getFile(file.id).isTrashed).toBeTrue();
  expect(ctx.getFile(other.id).isTrashed).toBeFalse();

  expect(ctx.impacts.at(-1)).toStrictEqual({
    effects: ['google.drive-trash'],
    reaches: [],
    undoable: false,
  });
});

test('it says what it moved, and leaves nothing to move again', async () => {
  const ctx = await setupTest();
  const file = await ctx.showFile();
  const moved = await ctx.moveToTrash(file.fileID);
  const again = await ctx.moveToTrash(file.fileID);

  expect(moved).toMatchObject({
    kind: 'done',
    value: { accountID: ctx.accountID, fileID: file.fileID, isTrashed: true },
  });

  expect(again).toMatchObject({ kind: 'refused', refusal: { kind: 'untrashable-file' } });
});

test('it moves nothing under a rule that denies it', async () => {
  const ctx = await setupTest();
  const file = await ctx.showFile();

  ctx.rules.rule = () => 'deny';

  const denied = await ctx.moveToTrash(file.fileID);

  expect(denied.kind).toBe('denied');
  expect(ctx.listWrites()).toStrictEqual([]);
});

test.each([
  { title: 'a folder', file: { mimeType: 'application/vnd.google-apps.folder' } },
  { title: 'a file in a shared drive', file: { driveID: 'club' } },
  { title: 'a shared file', file: { isShared: true } },
  { title: "another account's file", file: { isOwned: false } },
  { title: 'a file that Google lets nobody move', file: { canTrash: false } },
  { title: 'a file in no folder', file: { parent: null } },
])('it refuses $title, before anyone is asked', async (row) => {
  const ctx = await setupTest();
  const file = await ctx.showFile(row.file);

  ctx.asks.add('google.drive-trash');

  const refused = await ctx.moveToTrash(file.fileID);
  const cards = await ctx.readCards();

  expect(refused).toMatchObject({ kind: 'refused', refusal: { kind: 'untrashable-file' } });
  expect(cards).toStrictEqual([]);
});

test.each([
  { title: 'version', change: {} },
  { title: 'name', change: { name: 'Seedlings' } },
  { title: 'owner', change: { isOwned: false } },
  { title: 'sharing', change: { isShared: true } },
  { title: 'right to move it', change: { canTrash: false } },
  { title: 'folder', change: { parent: 'elsewhere' } },
  { title: 'type', change: { mimeType: 'application/pdf' } },
  { title: 'drive', change: { driveID: 'club' } },
])('it moves nothing when the $title of the file changes while its card waits', async (row) => {
  const ctx = await setupTest();
  const file = await ctx.showFile();

  ctx.asks.add('google.drive-trash');

  await ctx.moveToTrash(file.fileID);

  ctx.changeFile(file.id, row.change);

  await ctx.approve();

  expect(ctx.listNotices()).toMatchObject([{ kind: 'sent', outcome: { kind: 'failed' } }]);
  expect(ctx.listWrites()).toStrictEqual([]);
});

test.each([
  'capabilities',
  'mimeType',
  'ownedByMe',
  'parents',
  'shared',
  'spaces',
  'trashed',
  'version',
])('it moves nothing when Google leaves out %s', async (field) => {
  const ctx = await setupTest();
  const file = await ctx.showFile();

  const facts = {
    id: file.id,
    name: 'Notes',
    mimeType: 'text/plain',
    version: '1',
    parents: [ROOT_FOLDER],
    spaces: ['drive'],
    ownedByMe: true,
    shared: false,
    trashed: false,
    capabilities: { canTrash: true },
  };

  ctx.google.answers.set(`https://www.googleapis.com/drive/v3/files/${file.id}`, () =>
    Response.json({ ...facts, [field]: undefined }),
  );

  const refused = await ctx.moveToTrash(file.fileID);

  expect(refused).toMatchObject({ kind: 'sent', outcome: { kind: 'failed' } });
  expect(ctx.listWrites()).toStrictEqual([]);
});

test.each([
  { title: 'moves a file in a folder of My Drive', parent: ROOT_FOLDER, isMoved: true },
  { title: 'moves no file whose folder is outside My Drive', parent: null, isMoved: false },
  { title: 'moves no file whose folders go round in a circle', parent: 'inbox', isMoved: false },
])('it $title', async (row) => {
  const ctx = await setupTest();

  ctx.drive.seed(ctx.address, {
    id: 'inbox',
    name: 'In progress',
    mimeType: 'application/vnd.google-apps.folder',
    parent: row.parent,
  });

  const file = await ctx.showFile({ parent: 'inbox' });

  await ctx.moveToTrash(file.fileID);

  expect(ctx.getFile(file.id).isTrashed).toBe(row.isMoved);
});

test('it moves nothing, and asks nothing, when Google does not say where My Drive starts', async () => {
  const ctx = await setupTest();
  const file = await ctx.showFile();

  ctx.google.answers.set('https://www.googleapis.com/drive/v3/files/root', () => Response.json({}));

  const refused = await ctx.moveToTrash(file.fileID);
  const cards = await ctx.readCards();

  expect(refused).toMatchObject({ kind: 'sent', outcome: { kind: 'failed' } });
  expect(cards).toStrictEqual([]);
  expect(ctx.listWrites()).toStrictEqual([]);
});

test('it waits as long as Google asks before a look, then sees that the version moved', async () => {
  const ctx = await setupTest();
  const file = await ctx.showFile();

  const address = `https://www.googleapis.com/drive/v3/files/${file.id}`;

  ctx.google.answers.set(address, () => {
    ctx.google.answers.delete(address);
    ctx.changeFile(file.id, {});

    return Response.json({}, { status: 429, headers: { 'retry-after': '15' } });
  });

  const refused = await ctx.actOverTime('google.drive-trash', { fileID: file.fileID });

  expect(refused.tookMs).toBeGreaterThanOrEqual(15_000);
  expect(refused.result).toMatchObject({ kind: 'sent', outcome: { kind: 'failed' } });
  expect(ctx.listWrites()).toStrictEqual([]);
});

test('it goes on after a look that broke off', async () => {
  const ctx = await setupTest();
  const file = await ctx.showFile();

  const address = `https://www.googleapis.com/drive/v3/files/${file.id}`;

  // The way out follows no redirect, and throws as it does for a connection that broke.
  ctx.google.answers.set(address, () => {
    ctx.google.answers.delete(address);

    return Response.redirect('https://example.org/');
  });

  const moved = await ctx.actOverTime('google.drive-trash', { fileID: file.fileID });

  expect(moved.result.kind).toBe('done');
  expect(ctx.listWrites()).toHaveLength(1);
});

test('it asks when the answer to the move is lost, with no look at the file', async () => {
  const ctx = await setupTest();
  const file = await ctx.showFile();

  ctx.loseAnswerTo('PATCH');

  await ctx.actOverTime('google.drive-trash', { fileID: file.fileID });

  const asked = ctx.google.requests.length;

  await ctx.advance(10 * 60_000);

  const cards = await ctx.readCards();

  // The poll for new mail goes on meanwhile.
  const looks = ctx.google.requests
    .slice(asked)
    .filter((request) => request.address.includes('/drive/'));

  expect(cards).toHaveLength(1);
  expect(looks).toStrictEqual([]);
});

test('it asks when Google answers the move with another file', async () => {
  const ctx = await setupTest();
  const file = await ctx.showFile();
  const other = await ctx.showFile({ name: 'Plant labels' });

  const address = `https://www.googleapis.com/drive/v3/files/${file.id}`;

  // Google answers the look before the move in the usual way, and the next request to the file is the move.
  ctx.runBefore('GET', file.id, () => {
    ctx.google.answers.set(address, () =>
      Response.json({
        id: other.id,
        name: 'Plant labels',
        mimeType: 'text/plain',
        version: '9',
        trashed: true,
      }),
    );
  });

  await ctx.moveToTrash(file.fileID);

  const cards = await ctx.readCards();

  expect(cards).toHaveLength(1);
});
