import { expect, test } from 'bun:test';
import { startEntryHost } from '../test-utils/start-entry-host.ts';

function setupTest() {
  return startEntryHost();
}

test('it locks all three parts of a card under one lock, which one tap opens', async () => {
  const ctx = await setupTest();
  const entryID = await ctx.addCard();
  const client = await ctx.lockEntry(entryID);
  const locked = await ctx.readEntry(entryID);
  const lockCount = await ctx.readLockKeyCount();
  const unlocked = await ctx.actWithTap(client, 'fern', 'vault.unlock', { entryID });
  const open = await ctx.readEntry(entryID);

  expect({ locked, lockCount, unlocked, open }).toMatchObject({
    locked: { isLocked: true },
    lockCount: 1,
    unlocked: { result: { kind: 'done' } },
    open: { isLocked: false },
  });
});

test('it leaves a locked password in no row or event that nixie can open', async () => {
  const ctx = await setupTest();
  const entryID = await ctx.addPassword();

  await ctx.lockEntry(entryID);

  const everything = await ctx.readEverything();

  expect(everything.includes('low-tide-at-dawn')).toBeFalse();
});

test('it refuses to lock an entry before locks are set up', async () => {
  const ctx = await setupTest();
  const entryID = await ctx.addPassword();
  const locked = await ctx.you.act('vault.lock', { entryID });

  expect(locked).toMatchObject({ kind: 'refused', refusal: { kind: 'no-lock' } });
});

test('it refuses to lock an entry twice', async () => {
  const ctx = await setupTest();
  const entryID = await ctx.addPassword();

  await ctx.lockEntry(entryID);

  const locked = await ctx.you.act('vault.lock', { entryID });

  expect(locked).toMatchObject({ kind: 'refused', refusal: { kind: 'is-locked' } });
});

test('it says that nixie can’t tell the length of a locked password', async () => {
  const ctx = await setupTest();
  const entryID = await ctx.addPassword();

  await ctx.lockEntry(entryID);

  const entry = await ctx.readEntry(entryID);

  expect(entry?.warning).toStartWith('The password is locked');
});
