import { expect, test } from 'bun:test';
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
  const file = await ctx.showFile({ name: 'Seed packets', isShared: true });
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
            { label: 'Shared', value: 'Others can read this file' },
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

  expect(again).toMatchObject({ kind: 'refused', refusal: { kind: 'trashed-file' } });
});

test('it moves nothing under a rule that denies it', async () => {
  const ctx = await setupTest();
  const file = await ctx.showFile();

  ctx.rules.rule = () => 'deny';

  const denied = await ctx.moveToTrash(file.fileID);

  expect(denied.kind).toBe('denied');
  expect(ctx.listWrites()).toStrictEqual([]);
});

test('it moves nothing when somebody shares the file while its card waits', async () => {
  const ctx = await setupTest();
  const file = await ctx.showFile();

  ctx.asks.add('google.drive-trash');

  await ctx.moveToTrash(file.fileID);

  ctx.changeFile(file.id, { isShared: true });

  await ctx.approve();

  expect(ctx.listNotices()).toMatchObject([{ kind: 'sent', outcome: { kind: 'failed' } }]);
  expect(ctx.listWrites()).toStrictEqual([]);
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
