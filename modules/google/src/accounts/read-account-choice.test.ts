import { expect, test } from 'bun:test';
import { DAY_MS } from '../constants.ts';
import { writeSeen } from '../items/write-seen.ts';
import { startGoogleHost } from '../test-utils/start-google-host.ts';
import { readAccountChoice } from './read-account-choice.ts';
import type { AccountAsk } from './read-account-choice.ts';
import { readIsOffered } from './read-is-offered.ts';

async function setupTest() {
  const host = await startGoogleHost();

  await host.setClient();

  const robin = { subject: '1001', address: 'robin@library.example' };
  const kit = { subject: '1002', address: 'kit@example.org' };

  return {
    ...host,
    robin,
    kit,
    choose: (asked: Partial<AccountAsk> = {}) =>
      host
        .getHost()
        .read(host.getFeature().feature, (tx) =>
          readAccountChoice(tx, { permission: 'gmail', isChange: false, onlyUses: [], ...asked }),
        ),
    readOffered: () =>
      host.getHost().read(host.getFeature().feature, (tx) => readIsOffered(tx, 'drive')),
    see: (accountID: string, googleID: string) =>
      host
        .getHost()
        .write(host.getFeature().feature, (tx) =>
          writeSeen(
            tx,
            { type: 'google.message', accountID, googleID, version: '1', facts: {} },
            90 * DAY_MS,
          ),
        ),
  };
}

test('it chooses the only account', async () => {
  const ctx = await setupTest();
  const accountID = await ctx.connect(ctx.robin);
  const choice = await ctx.choose();

  expect(choice).toMatchObject({ kind: 'chosen', account: { accountID } });
});

test('it refuses while no account is connected', async () => {
  const ctx = await setupTest();
  const choice = await ctx.choose();

  expect(choice).toStrictEqual({ kind: 'refused', refusal: { kind: 'no-account' } });
});

test('it asks which of several accounts fits, and takes the one that is named', async () => {
  const ctx = await setupTest();
  const robinID = await ctx.connect(ctx.robin);
  const kitID = await ctx.connect(ctx.kit);
  const open = await ctx.choose();
  const named = await ctx.choose({ accountID: kitID });

  expect(open).toStrictEqual({
    kind: 'refused',
    refusal: {
      kind: 'choose-account',
      accounts: [
        { accountID: robinID, address: 'robin@library.example' },
        { accountID: kitID, address: 'kit@example.org' },
      ],
    },
  });

  expect(named).toMatchObject({ kind: 'chosen', account: { accountID: kitID } });
});

test('it chooses the one account of several that is on and has the permission', async () => {
  const ctx = await setupTest();
  const robinID = await ctx.connect(ctx.robin);

  await ctx.connect(ctx.kit, { leftOut: ['gmail'] });

  const thirdID = await ctx.connect({ subject: '1004', address: 'sam@example.org' });

  await ctx.act('google.turn-off', { accountID: thirdID });

  const choice = await ctx.choose();

  expect(choice).toMatchObject({ kind: 'chosen', account: { accountID: robinID } });
});

test('it reads an account that the work may not use as one that is not there', async () => {
  const ctx = await setupTest();
  const robinID = await ctx.connect(ctx.robin);
  const kitID = await ctx.connect(ctx.kit);
  const messageID = await ctx.see(robinID, '18c2');

  const onlyUses = [{ type: 'google.account', in: [kitID] }];

  const open = await ctx.choose({ onlyUses });
  const named = await ctx.choose({ onlyUses, accountID: robinID });
  const item = await ctx.choose({ onlyUses, itemIDs: [messageID] });
  const none = await ctx.choose({ onlyUses: [{ type: 'google.account', in: ['not-there'] }] });

  const refused = { kind: 'refused' as const, refusal: { kind: 'no-account' as const } };

  expect(open).toMatchObject({ kind: 'chosen', account: { accountID: kitID } });
  expect({ named, item, none }).toStrictEqual({ named: refused, item: refused, none: refused });
});

test('it refuses an account that is off, whether the call names it or not', async () => {
  const ctx = await setupTest();
  const accountID = await ctx.connect(ctx.robin);

  await ctx.act('google.turn-off', { accountID });

  const open = await ctx.choose();
  const named = await ctx.choose({ accountID });

  const refused = {
    kind: 'refused' as const,
    refusal: { kind: 'account-off' as const, accountID },
  };

  expect({ open, named }).toStrictEqual({ open: refused, named: refused });
});

test('it says whether you left a permission out or its API is off', async () => {
  const ctx = await setupTest();

  ctx.google.offAPIs.add('calendar');

  const accountID = await ctx.connect(ctx.robin, { leftOut: ['drive'] });
  const drive = await ctx.choose({ permission: 'drive' });
  const calendar = await ctx.choose({ permission: 'calendar' });

  expect({ drive, calendar }).toStrictEqual({
    drive: {
      kind: 'refused',
      refusal: { kind: 'not-granted', accountID, permission: 'drive', why: 'left-out' },
    },
    calendar: {
      kind: 'refused',
      refusal: { kind: 'not-granted', accountID, permission: 'calendar', why: 'api-off' },
    },
  });
});

test('it refuses a change of an account whose sign-in ended, and lets a read go on', async () => {
  const ctx = await setupTest();
  const accountID = await ctx.connect(ctx.robin);

  ctx.google.endGrants(ctx.robin.address);

  await ctx.advance(DAY_MS);

  const change = await ctx.choose({ isChange: true });
  const read = await ctx.choose();

  expect(change).toStrictEqual({
    kind: 'refused',
    refusal: { kind: 'sign-in-again', accountID },
  });

  expect(read).toMatchObject({ kind: 'chosen', account: { accountID, state: 'ended' } });
});

test('it takes the account of the items before the one that is named', async () => {
  const ctx = await setupTest();
  const robinID = await ctx.connect(ctx.robin);
  const kitID = await ctx.connect(ctx.kit);
  const first = await ctx.see(robinID, '18c2');
  const second = await ctx.see(robinID, '18c3');
  const choice = await ctx.choose({ itemIDs: [first, second, first], accountID: kitID });

  expect(choice).toMatchObject({ kind: 'chosen', account: { accountID: robinID } });
});

test('it refuses the items of two accounts in one call, and an item that nixie never showed', async () => {
  const ctx = await setupTest();
  const robinID = await ctx.connect(ctx.robin);
  const kitID = await ctx.connect(ctx.kit);
  const first = await ctx.see(robinID, '18c2');
  const second = await ctx.see(kitID, '18c2');
  const mixed = await ctx.choose({ itemIDs: [first, second] });
  const unknown = await ctx.choose({ itemIDs: [first, 'not-there'] });

  expect({ mixed, unknown }).toStrictEqual({
    mixed: { kind: 'refused', refusal: { kind: 'mixed-accounts' } },
    unknown: { kind: 'refused', refusal: { kind: 'unknown-item' } },
  });
});

test('it offers a tool only while an account that is on has its permission', async () => {
  const ctx = await setupTest();
  const none = await ctx.readOffered();
  const accountID = await ctx.connect(ctx.robin, { leftOut: ['drive'] });
  const leftOut = await ctx.readOffered();

  await ctx.connect(ctx.robin, { accountID });

  const granted = await ctx.readOffered();

  await ctx.act('google.turn-off', { accountID });

  const off = await ctx.readOffered();

  expect({ none, leftOut, granted, off }).toStrictEqual({
    none: false,
    leftOut: false,
    granted: true,
    off: false,
  });
});
