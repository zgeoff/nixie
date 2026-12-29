import { expect, expectTypeOf, test } from 'bun:test';
import type { PutResult, PutSecret, PutTx } from '@heynixie/secrets';
import { buildFoundPage } from '@heynixie/secrets/test-utils';
import invariant from 'tiny-invariant';
import type { Vault } from './create-vault.ts';
import { createTestLockClient } from './lock/cipher/test-utils/create-test-lock-client.ts';
import { startEntryHost } from './test-utils/start-entry-host.ts';
import { startGateHost } from './test-utils/start-gate-host.ts';
import { startLockHost } from './test-utils/start-lock-host.ts';

async function setupTest() {
  const host = await startLockHost();

  const client = createTestLockClient();

  return { ...host, client };
}

test('it fills separate expiry fields from a locked card using its existing parts', async () => {
  const browserCalls: unknown[] = [];

  const host = await startEntryHost({
    fillPage: async (fill) => {
      const opening = await fill.open(buildFoundPage('https://garden.test', ...fill.fields));

      browserCalls.push({ cardFields: fill.cardFields, opening });

      return { kind: 'filled', hasFilled: true, page: { text: 'Thanks' } };
    },
  });

  const added = await host.you.act('vault.add', {
    kind: 'card',
    label: 'Garden shop fixture',
    number: '0000000000000039',
    expiry: '06/2038',
    code: '518',
  });

  invariant(added.kind === 'done', 'the test card was saved');

  const entryID = added.value.entryID;

  const client = await host.lockEntry(entryID);

  const paid = await host.actWithTap(client, 'fern', 'safe.pay', {
    entryID,
    shop: 'garden.test',
    splitExpiry: true,
  });

  expect(paid.result).toMatchObject({ kind: 'done', value: { line: 'filled' } });

  expect(browserCalls).toStrictEqual([
    {
      cardFields: [
        { control: 'E1', part: 'number' },
        { control: 'E4', part: 'expiryMonth' },
        { control: 'E5', part: 'expiryYear' },
        { control: 'E3', part: 'securityCode' },
      ],
      opening: {
        kind: 'opened',
        values: [
          { control: 'E1', value: '0000000000000039' },
          { control: 'E4', value: '06' },
          { control: 'E5', value: '38' },
          { control: 'E3', value: '518' },
        ],
      },
    },
  ]);
});

test('it opens a locked secret with the recovery code after every passkey ended', async () => {
  const ctx = await setupTest();

  ctx.live.add('fern');

  await ctx.setUp(ctx.client, 'fern', 'code-moss');

  const ref = await ctx.put('sow-deep-at-dawn');

  await ctx.lock([ref]);
  await ctx.endPasskey('fern');

  const view = await ctx.readView();

  const privateKey = ctx.client.openCopy(
    view.recoveryCopy,
    { kind: 'recovery', code: 'code-moss' },
    view.salt,
  );

  invariant(privateKey, 'the recovery copy opens');

  ctx.live.add('reed');

  const passkey = { kind: 'passkey', passkeyID: 'reed' } as const;
  const copy = ctx.client.sealCopy(privateKey, passkey, view.salt);

  await ctx.you.act('vault.add-lock-copy', {
    publicKeyDigest: view.publicKeyDigest,
    passkeyID: 'reed',
    copy,
  });

  const revealed = await ctx.actWithTap(ctx.client, 'reed', 'secrets.reveal', { ref });

  expect({ copiesLeft: view.copies, revealed: revealed.result }).toMatchObject({
    copiesLeft: [],
    revealed: { kind: 'done', value: { value: 'sow-deep-at-dawn' } },
  });
});

test('it leaves no key store row that opens the secret without the entry key', async () => {
  const ctx = await setupTest();

  ctx.live.add('fern');

  await ctx.setUp(ctx.client, 'fern', 'code-moss');

  const ref = await ctx.put('sow-deep-at-dawn');
  const before = await ctx.readEverything();

  await ctx.lock([ref]);

  const after = await ctx.readEverything();

  expect([before.includes('sow-deep-at-dawn'), after.includes('sow-deep-at-dawn')]).toStrictEqual([
    true,
    false,
  ]);
});

test('it opens a recovery copy with the code and the salt that wrapped it', async () => {
  const ctx = await setupTest();

  ctx.live.add('fern');

  await ctx.setUp(ctx.client, 'fern', 'code-moss');

  const view = await ctx.readView();

  const open = (code: string) =>
    ctx.client.openCopy(view.recoveryCopy, { kind: 'recovery', code }, view.salt);

  const opened = open('code-moss');
  const other = open('code-reed');

  invariant(opened, 'the recovery copy opens');

  expect({
    isSame: Buffer.from(opened).equals(ctx.client.privateKey),
    other,
  }).toStrictEqual({ isSame: true, other: null });
});

test('#replaceRecoveryCode replaces the recovery copy and destroys the old one', async () => {
  const ctx = await setupTest();

  ctx.live.add('fern');

  await ctx.setUp(ctx.client, 'fern', 'code-moss');

  const before = await ctx.readView();

  const recoveryCopy = ctx.client.sealCopy(
    ctx.client.privateKey,
    { kind: 'recovery', code: 'code-reed' },
    before.salt,
  );

  await ctx.you.act('vault.replace-recovery-copy', {
    publicKeyDigest: before.publicKeyDigest,
    replaces: before.recoveryVersion,
    recoveryCopy,
  });

  const kept = await ctx.testHost.readKindPayloads('vault.recovery-copy-set');
  const everything = await ctx.readEverything();

  expect({
    view: await ctx.readView(),
    kept: kept.map((payload) => payload.kind),
    hasOld: everything.includes(before.recoveryCopy),
  }).toStrictEqual({
    view: { ...before, recoveryCopy, recoveryVersion: 2 },
    kept: ['erased', 'present'],
    hasOld: false,
  });
});

test('#replaceRecoveryCode refuses the second of 2 replacements whose challenges returned the same recovery copy', async () => {
  const ctx = await setupTest();

  ctx.live.add('fern');

  await ctx.setUp(ctx.client, 'fern', 'code-moss');

  const before = await ctx.readView();

  const replace = (recoveryCopy: string) =>
    ctx.you.act('vault.replace-recovery-copy', {
      publicKeyDigest: before.publicKeyDigest,
      replaces: before.recoveryVersion,
      recoveryCopy,
    });

  const results = await Promise.all([replace('A'.repeat(64)), replace('B'.repeat(64))]);
  const after = await ctx.readView();

  const won = results.findIndex((result) => result.kind === 'done');

  expect({
    kinds: results.map((result) => result.kind).toSorted(),
    kept: after.recoveryCopy,
  }).toStrictEqual({ kinds: ['done', 'refused'], kept: ['A', 'B'][won]?.repeat(64) ?? '' });
});

test('#revoke of the last copy removes the public key and the recovery copy while no entry is sealed', async () => {
  const ctx = await setupTest();

  ctx.live.add('fern');

  await ctx.setUp(ctx.client, 'fern', 'code-moss');
  await ctx.endPasskey('fern');

  const pairs = await ctx.testHost.readKindPayloads('vault.lock-set-up');
  const recovery = await ctx.testHost.readKindPayloads('vault.recovery-copy-set');

  expect({
    view: await ctx.readLock(),
    kinds: [...pairs, ...recovery].map((payload) => payload.kind),
  }).toStrictEqual({ view: null, kinds: ['erased', 'erased'] });
});

test('it gives the key back to the action it was held for and to no other', async () => {
  const ctx = await setupTest();

  ctx.live.add('fern');

  await ctx.setUp(ctx.client, 'fern', 'code-moss');

  const ref = await ctx.put('sow-deep-at-dawn');

  await ctx.lock([ref]);

  const holder = await ctx.askUnlock(ref);
  const other = await ctx.askUnlock(ref);

  await ctx.holdKey(ctx.client, 'fern', holder, ref);

  await expect(ctx.unlockAs(other, ref)).rejects.toThrow('that secret is locked');

  await ctx.unlockAs(holder, ref);

  const view = await ctx.readView();

  expect(view.locked).toBe(0);
});

test('it finds no key once the tap lifetime has passed', async () => {
  const ctx = await setupTest();

  ctx.live.add('fern');

  await ctx.setUp(ctx.client, 'fern', 'code-moss');

  const ref = await ctx.put('sow-deep-at-dawn');

  await ctx.lock([ref]);

  const actionID = await ctx.askUnlock(ref);

  await ctx.holdKey(ctx.client, 'fern', actionID, ref);

  ctx.clock.advance(120_000);

  await expect(ctx.unlockAs(actionID, ref)).rejects.toThrow('that secret is locked');
});

test('it finds no key whose time runs out while nixie reads whether the work goes on', async () => {
  const ctx = await setupTest();

  ctx.live.add('fern');

  await ctx.setUp(ctx.client, 'fern', 'code-moss');

  const ref = await ctx.put('sow-deep-at-dawn');

  await ctx.lock([ref]);

  const actionID = await ctx.askUnlock(ref);

  await ctx.holdKey(ctx.client, 'fern', actionID, ref);

  ctx.duringNextWorkRead(() => {
    ctx.clock.advance(120_000);
  });

  await expect(ctx.unlockAs(actionID, ref)).rejects.toThrow('locked');
});

test('it still finds the key just before the tap lifetime has passed', async () => {
  const ctx = await setupTest();

  ctx.live.add('fern');

  await ctx.setUp(ctx.client, 'fern', 'code-moss');

  const ref = await ctx.put('sow-deep-at-dawn');

  await ctx.lock([ref]);

  const actionID = await ctx.askUnlock(ref);

  await ctx.holdKey(ctx.client, 'fern', actionID, ref);

  ctx.clock.advance(119_999);

  await ctx.unlockAs(actionID, ref);

  const view = await ctx.readView();

  expect(view.locked).toBe(0);
});

test('it drops the key of an action whose task paused and resumed before the sweep read it', async () => {
  const ctx = await setupTest();

  ctx.live.add('fern');

  await ctx.setUp(ctx.client, 'fern', 'code-moss');

  const ref = await ctx.put('sow-deep-at-dawn');

  await ctx.lock([ref]);

  const actionID = await ctx.askUnlock(ref);

  await ctx.holdKey(ctx.client, 'fern', actionID, ref);

  ctx.clock.advance(1000);

  await ctx.holdTask();

  ctx.clock.advance(1000);

  await ctx.releaseTask();

  await expect(ctx.unlockAs(actionID, ref)).rejects.toThrow('that secret is locked');
});

test('it drops the key of an action that a stop cancelled', async () => {
  const ctx = await setupTest();

  ctx.live.add('fern');

  await ctx.setUp(ctx.client, 'fern', 'code-moss');

  const ref = await ctx.put('sow-deep-at-dawn');

  await ctx.lock([ref]);

  const actionID = await ctx.askUnlock(ref);

  await ctx.holdKey(ctx.client, 'fern', actionID, ref);
  await ctx.stopTask();

  await expect(ctx.unlockAs(actionID, ref)).rejects.toThrow('that secret is locked');
});

test('it records a forget when a secret is locked', async () => {
  const ctx = await setupTest();

  ctx.live.add('fern');

  await ctx.setUp(ctx.client, 'fern', 'code-moss');

  const ref = await ctx.put('sow-deep-at-dawn');
  const before = await ctx.countForgotten();

  await ctx.lock([ref]);

  const after = await ctx.countForgotten();

  expect(after).toBeGreaterThan(before);
});

test('it records a forget on unlocking a secret and on replacing the recovery code', async () => {
  const ctx = await setupTest();

  ctx.live.add('fern');

  await ctx.setUp(ctx.client, 'fern', 'code-moss');

  const ref = await ctx.put('sow-deep-at-dawn');

  await ctx.lock([ref]);

  const locked = await ctx.countForgotten();

  await ctx.actWithTap(ctx.client, 'fern', 'safe.unlock', { ref });

  const unlocked = await ctx.countForgotten();
  const view = await ctx.readView();

  await ctx.you.act('vault.replace-recovery-copy', {
    publicKeyDigest: view.publicKeyDigest,
    replaces: view.recoveryVersion,
    recoveryCopy: 'A'.repeat(64),
  });

  const replaced = await ctx.countForgotten();

  expect([view.locked, unlocked > locked, replaced > unlocked]).toStrictEqual([0, true, true]);
});

test('it keeps one pair of two set-ups at once', async () => {
  const ctx = await setupTest();

  const other = createTestLockClient();

  ctx.live.add('fern').add('reed');

  const results = await Promise.all([
    ctx.setUp(ctx.client, 'fern', 'code-moss'),
    ctx.setUp(other, 'reed', 'code-reed'),
  ]);

  const won = results[0].kind === 'done' ? ctx.client : other;
  const holder = won === other ? 'reed' : 'fern';

  const view = await ctx.readView();
  const ref = await ctx.put('sow-deep-at-dawn');

  await ctx.lock([ref]);

  const revealed = await ctx.actWithTap(won, holder, 'secrets.reveal', { ref });

  expect({
    kinds: results.map((result) => result.kind).toSorted(),
    publicKey: view.publicKey,
    holders: view.copies.map((copy) => copy.passkeyID),
    revealed: revealed.result,
  }).toStrictEqual({
    kinds: ['done', 'refused'],
    publicKey: won.publicKey,
    holders: [holder],
    revealed: expect.objectContaining({ kind: 'done', value: { value: 'sow-deep-at-dawn' } }),
  });
});

test('it changes nothing for a passkey copy or a recovery copy of another pair', async () => {
  const ctx = await setupTest();

  ctx.live.add('fern').add('reed');

  await ctx.setUp(ctx.client, 'fern', 'code-moss');

  const before = await ctx.readView();

  const other = createTestLockClient();
  const publicKeyDigest = other.publicKeyDigest;

  const added = await ctx.you.act('vault.add-lock-copy', {
    publicKeyDigest,
    passkeyID: 'reed',
    copy: 'A'.repeat(64),
  });

  const replaced = await ctx.you.act('vault.replace-recovery-copy', {
    publicKeyDigest,
    replaces: before.recoveryVersion,
    recoveryCopy: 'A'.repeat(64),
  });

  expect({ added, replaced, view: await ctx.readView() }).toStrictEqual({
    added: {
      kind: 'refused',
      actionID: expect.any(String),
      refusal: { kind: 'stale' },
      sentence: 'The locks changed since that copy was made.',
    },
    replaced: {
      kind: 'refused',
      actionID: expect.any(String),
      refusal: { kind: 'stale' },
      sentence: 'The recovery code changed since that copy was made.',
    },
    view: before,
  });
});

test('it refuses a copy for a passkey that is not live', async () => {
  const ctx = await setupTest();

  ctx.live.add('fern');

  await ctx.setUp(ctx.client, 'fern', 'code-moss');

  const before = await ctx.readView();

  const added = await ctx.you.act('vault.add-lock-copy', {
    publicKeyDigest: before.publicKeyDigest,
    passkeyID: 'reed',
    copy: 'A'.repeat(64),
  });

  expect({ added, view: await ctx.readView() }).toMatchObject({
    added: { kind: 'refused', refusal: { kind: 'no-passkey' } },
    view: before,
  });
});

test('it opens nothing with a key whose passkey ended after the tap', async () => {
  const ctx = await setupTest();

  ctx.live.add('fern');

  await ctx.setUp(ctx.client, 'fern', 'code-moss');

  const ref = await ctx.put('sow-deep-at-dawn');

  await ctx.lock([ref]);

  const actionID = await ctx.askUnlock(ref);

  await ctx.holdKey(ctx.client, 'fern', actionID, ref);
  await ctx.endPasskey('fern');

  await expect(ctx.unlockAs(actionID, ref)).rejects.toThrow('that secret is locked');
});

test('it opens nothing with a key whose passkey ended unheard after the tap', async () => {
  const ctx = await setupTest();

  ctx.live.add('fern');

  await ctx.setUp(ctx.client, 'fern', 'code-moss');

  const ref = await ctx.put('sow-deep-at-dawn');

  await ctx.lock([ref]);

  const actionID = await ctx.askUnlock(ref);

  await ctx.holdKey(ctx.client, 'fern', actionID, ref);

  ctx.live.delete('fern');

  await expect(ctx.unlockAs(actionID, ref)).rejects.toThrow('that secret is locked');
});

test('it gives each of several reveals at once the key of its own tap alone', async () => {
  const ctx = await setupTest();

  ctx.live.add('fern');

  await ctx.setUp(ctx.client, 'fern', 'code-moss');

  const first = await ctx.put('sow-deep-at-dawn');
  const second = await ctx.put('water-the-beans');

  await ctx.lock([first]);
  await ctx.lock([second]);

  const [one, two, bare] = await Promise.all([
    ctx.actWithTap(ctx.client, 'fern', 'secrets.reveal', { ref: first }),
    ctx.actWithTap(ctx.client, 'fern', 'secrets.reveal', { ref: second }),
    ctx.you.act('secrets.reveal', { ref: first }),
  ]);

  expect([one.result, two.result, bare]).toMatchObject([
    { kind: 'done', value: { value: 'sow-deep-at-dawn' } },
    { kind: 'done', value: { value: 'water-the-beans' } },
    { kind: 'refused', refusal: { kind: 'locked' } },
  ]);
});

test('it refuses a reveal of a locked secret without a key', async () => {
  const ctx = await setupTest();

  ctx.live.add('fern');

  await ctx.setUp(ctx.client, 'fern', 'code-moss');

  const ref = await ctx.put('sow-deep-at-dawn');

  await ctx.lock([ref]);

  const revealed = await ctx.you.act('secrets.reveal', { ref });

  expect(revealed).toMatchObject({ kind: 'refused', refusal: { kind: 'locked' } });
});

test('it opens a locked secret with your tap while all of nixie is paused', async () => {
  const ctx = await setupTest();

  ctx.live.add('fern');

  await ctx.setUp(ctx.client, 'fern', 'code-moss');

  const ref = await ctx.put('sow-deep-at-dawn');

  await ctx.lock([ref]);
  await ctx.you.act('kernel.pause', {});

  const revealed = await ctx.actWithTap(ctx.client, 'fern', 'secrets.reveal', { ref });

  expect(revealed).toMatchObject({
    run: { kind: 'ran' },
    result: { kind: 'done', value: { value: 'sow-deep-at-dawn' } },
  });
});

test('it opens a locked secret with your tap in a restored store before you resume', async () => {
  const ctx = await setupTest();

  ctx.live.add('fern');

  await ctx.setUp(ctx.client, 'fern', 'code-moss');

  const ref = await ctx.put('sow-deep-at-dawn');

  await ctx.lock([ref]);
  await ctx.testHost.writeRestored({ copyID: 'copy-1', takenAtMs: 0 });

  const revealed = await ctx.actWithTap(ctx.client, 'fern', 'secrets.reveal', { ref });

  expect(revealed).toMatchObject({
    run: { kind: 'ran' },
    result: { kind: 'done', value: { value: 'sow-deep-at-dawn' } },
  });
});

test('it opens a locked secret when a pause comes and goes between your tap and the reveal', async () => {
  const ctx = await setupTest();

  ctx.live.add('fern');

  await ctx.setUp(ctx.client, 'fern', 'code-moss');

  const ref = await ctx.put('sow-deep-at-dawn');

  await ctx.lock([ref]);

  const act = { operation: 'secrets.reveal', input: { ref } };

  const tap = await ctx.readTap(ctx.client, 'fern', act);

  const acted: { result: unknown } = { result: null };

  await ctx.runWithTapKey(tap.given, tap.for, async (noteAction) => {
    await ctx.you.act('kernel.pause', {});

    ctx.clock.advance(1000);

    await ctx.you.act('kernel.resume', {});

    acted.result = await ctx.you.act('secrets.reveal', act.input, { onStarted: noteAction });

    return true;
  });

  expect(acted.result).toMatchObject({ kind: 'done', value: { value: 'sow-deep-at-dawn' } });
});

test('it unlocks a secret with your tap while all of nixie is paused', async () => {
  const ctx = await setupTest();

  ctx.live.add('fern');

  await ctx.setUp(ctx.client, 'fern', 'code-moss');

  const ref = await ctx.put('sow-deep-at-dawn');

  await ctx.lock([ref]);
  await ctx.you.act('kernel.pause', {});

  const unlocked = await ctx.actWithTap(ctx.client, 'fern', 'safe.unlock', { ref });
  const view = await ctx.readView();

  expect({ result: unlocked.result, locked: view.locked }).toMatchObject({
    result: { kind: 'done' },
    locked: 0,
  });
});

test('it keeps a new secret under a lock with your tap while all of nixie is paused', async () => {
  const ctx = await setupTest();

  ctx.live.add('fern');

  await ctx.setUp(ctx.client, 'fern', 'code-moss');

  const ref = await ctx.put('sow-deep-at-dawn');

  await ctx.lock([ref]);
  await ctx.you.act('kernel.pause', {});

  const input = { value: 'water-the-beans', label: 'pond', lockWith: ref };

  const added = await ctx.actWithTap(ctx.client, 'fern', 'safe.put', input);
  const view = await ctx.readView();

  expect({ result: added.result, locked: view.locked }).toMatchObject({
    result: { kind: 'done' },
    locked: 2,
  });
});

test('it replaces a locked secret with your tap while all of nixie is paused', async () => {
  const ctx = await setupTest();

  ctx.live.add('fern');

  await ctx.setUp(ctx.client, 'fern', 'code-moss');

  const ref = await ctx.put('sow-deep-at-dawn');

  await ctx.lock([ref]);
  await ctx.you.act('kernel.pause', {});

  const input = { ref, value: 'water-the-beans' };

  const replaced = await ctx.actWithTap(ctx.client, 'fern', 'safe.replace', input);
  const revealed = await ctx.actWithTap(ctx.client, 'fern', 'secrets.reveal', { ref });

  expect({ replaced: replaced.result, revealed: revealed.result }).toMatchObject({
    replaced: { kind: 'done' },
    revealed: { kind: 'done', value: { value: 'water-the-beans' } },
  });
});

test('it finds no key for an unlock that waits while all of nixie is paused', async () => {
  const ctx = await setupTest();

  ctx.live.add('fern');

  await ctx.setUp(ctx.client, 'fern', 'code-moss');

  const ref = await ctx.put('sow-deep-at-dawn');

  await ctx.lock([ref]);

  const actionID = await ctx.askUnlock(ref);

  await ctx.holdKey(ctx.client, 'fern', actionID, ref);
  await ctx.you.act('kernel.pause', {});

  await expect(ctx.unlockAs(actionID, ref)).rejects.toThrow('that secret is locked');
});

test('it finds no key for an unlock that waited through a pause of all of nixie', async () => {
  const ctx = await setupTest();

  ctx.live.add('fern');

  await ctx.setUp(ctx.client, 'fern', 'code-moss');

  const ref = await ctx.put('sow-deep-at-dawn');

  await ctx.lock([ref]);

  const actionID = await ctx.askUnlock(ref);

  await ctx.holdKey(ctx.client, 'fern', actionID, ref);

  ctx.clock.advance(1000);

  await ctx.you.act('kernel.pause', {});

  ctx.clock.advance(1000);

  await ctx.you.act('kernel.resume', {});

  await expect(ctx.unlockAs(actionID, ref)).rejects.toThrow('that secret is locked');
});

test('it drops the key of your own unlock once it waits on a card through a pause', async () => {
  const ctx = await setupTest();

  ctx.live.add('fern');

  await ctx.setUp(ctx.client, 'fern', 'code-moss');

  const ref = await ctx.put('sow-deep-at-dawn');

  await ctx.lock([ref]);

  ctx.asks.add('safe.unlock');

  const asked = await ctx.actWithTap(ctx.client, 'fern', 'safe.unlock', { ref });
  const approval = await ctx.readApproval();

  ctx.clock.advance(1000);

  await ctx.you.act('kernel.pause', {});

  ctx.clock.advance(1000);

  await ctx.you.act('kernel.resume', {});
  await ctx.you.act('kernel.answer', approval);

  const view = await ctx.readView();

  expect({ asked: asked.result, locked: view.locked }).toMatchObject({
    asked: { kind: 'asked' },
    locked: 1,
  });
});

test('it refuses a reveal with your tap for work that is itself held, also while all of nixie is paused', async () => {
  const ctx = await setupTest();

  ctx.live.add('fern');

  await ctx.setUp(ctx.client, 'fern', 'code-moss');

  const ref = await ctx.put('sow-deep-at-dawn');

  await ctx.lock([ref]);

  const act = { operation: 'secrets.reveal', input: { ref } };

  const tap = await ctx.readTap(ctx.client, 'fern', act);

  const acted: { result: unknown } = { result: null };

  await ctx.you.act('kernel.pause', {});
  await ctx.holdTask();

  await ctx.runWithTapKey(tap.given, tap.for, async (noteAction) => {
    acted.result = await ctx.actForTask('secrets.reveal', act.input, noteAction);

    return false;
  });

  expect(acted.result).toMatchObject({ kind: 'refused', refusal: { kind: 'locked' } });
});

test('it keeps a revealed value and the key of its tap in no row, event or log line', async () => {
  const ctx = await setupTest();

  ctx.live.add('fern');

  await ctx.setUp(ctx.client, 'fern', 'code-moss');

  const ref = await ctx.put('sow-deep-at-dawn');

  await ctx.lock([ref]);

  const act = { operation: 'secrets.reveal', input: { ref } };

  const tap = await ctx.readTap(ctx.client, 'fern', act);
  const revealed = await ctx.actWithTap(ctx.client, 'fern', act.operation, act.input);
  const everything = await ctx.readEverything();
  const settled = await ctx.testHost.readKindPayloads('kernel.action-settled');

  expect({
    revealed: revealed.result,
    hasAction: everything.includes('secrets.reveal'),
    hasValue: everything.includes('sow-deep-at-dawn'),
    hasKey: everything.includes(tap.given.key),
    kept: settled.at(-1),
  }).toMatchObject({
    revealed: { kind: 'done', value: { value: 'sow-deep-at-dawn' } },
    hasAction: true,
    hasValue: false,
    hasKey: false,

    // not even a digest, which a short value could be found by
    kept: {
      payload: { result: { value: { value: expect.stringMatching(/^nixie-keeps-no-copy/u) } } },
    },
  });
});

test('it reads the public half and the encrypted copies of your locks with no tap, and the log keeps nothing of them from the read', async () => {
  const ctx = await setupTest();

  ctx.live.add('fern');

  await ctx.setUp(ctx.client, 'fern', 'code-moss');

  const ref = await ctx.put('sow-deep-at-dawn');

  await ctx.lock([ref]);

  const read = await ctx.you.act('vault.read-lock', {});
  const settled = await ctx.testHost.readKindPayloads('kernel.action-settled');

  const kept = JSON.stringify(settled.at(-1));

  expect({
    read,
    hasMark: kept.includes('"lock":"nixie-keeps-no-copy'),
    hasKey: kept.includes(ctx.client.publicKey),
  }).toStrictEqual({
    read: {
      kind: 'done',
      actionID: expect.any(String),

      // the parts of the lock that it read, which the web server leaves out
      sources: expect.any(Array),
      value: {
        isSetUp: true,
        locked: 1,
        lock: {
          salt: expect.any(String),
          publicKey: ctx.client.publicKey,
          publicKeyDigest: expect.any(String),
          copies: [{ passkeyID: 'fern', copy: expect.any(String) }],
          recoveryCopy: expect.any(String),
          recoveryVersion: 1,
          locked: 1,
        },
      },
    },
    hasMark: true,
    hasKey: false,
  });
});

test('it gives the web server the salt and the copies alone, and nothing while no locks are set up', async () => {
  const ctx = await setupTest();

  ctx.live.add('fern');

  const before = await ctx.readLockCopies();

  await ctx.setUp(ctx.client, 'fern', 'code-moss');

  const after = await ctx.readLockCopies();
  const view = await ctx.readView();

  expect([before, after]).toStrictEqual([null, { salt: view.salt, copies: view.copies }]);
});

test('it takes a locked value off the scrub', async () => {
  const ctx = await setupTest();

  ctx.live.add('fern');

  await ctx.setUp(ctx.client, 'fern', 'code-moss');

  const ref = await ctx.put('sow-deep-at-dawn');

  const before = ctx.service.scrubText('sow-deep-at-dawn');

  await ctx.lock([ref]);

  expect([before, ctx.service.scrubText('sow-deep-at-dawn')]).toStrictEqual([
    '[secret removed]',
    'sow-deep-at-dawn',
  ]);
});

test('it goes on scrubbing a locked value that another kept secret has too', async () => {
  const ctx = await setupTest();

  ctx.live.add('fern');

  await ctx.setUp(ctx.client, 'fern', 'code-moss');

  const ref = await ctx.put('sow-deep-at-dawn');

  await ctx.put('sow-deep-at-dawn');
  await ctx.lock([ref]);

  expect(ctx.service.scrubText('sow-deep-at-dawn')).toBe('[secret removed]');
});

test('it keeps a new secret under the lock of another with the key of its own tap', async () => {
  const ctx = await setupTest();

  ctx.live.add('fern');

  await ctx.setUp(ctx.client, 'fern', 'code-moss');

  const ref = await ctx.put('sow-deep-at-dawn');

  await ctx.lock([ref]);

  const input = { value: 'water-the-beans', label: 'pond', lockWith: ref };

  const bare = await ctx.you.act('safe.put', input);
  const tapped = await ctx.actWithTap(ctx.client, 'fern', 'safe.put', input);
  const view = await ctx.readView();

  expect({ bare, tapped: tapped.result, locked: view.locked }).toMatchObject({
    bare: { kind: 'failed' },
    tapped: { kind: 'done' },
    locked: 2,
  });
});

test('it refuses a public key of 2048 bits', async () => {
  const ctx = await setupTest();

  ctx.live.add('fern');

  const short = createTestLockClient(2048);

  const result = await ctx.setUp(short, 'fern', 'code-moss');

  expect({ result, view: await ctx.readLock() }).toMatchObject({
    result: { kind: 'refused', refusal: { kind: 'bad-key' } },
    view: null,
  });
});

test('it refuses a public key whose base64url has spare bits set', async () => {
  const ctx = await setupTest();

  ctx.live.add('fern');

  // 422 bytes end in a character with 2 spare bits, and the next character sets one of them.
  const last = ctx.client.publicKey.codePointAt(-1 + ctx.client.publicKey.length);

  invariant(last !== undefined, 'the key is not empty');

  const publicKey = `${ctx.client.publicKey.slice(0, -1)}${String.fromCodePoint(last + 1)}`;

  const result = await ctx.setUp({ ...ctx.client, publicKey }, 'fern', 'code-moss');

  expect({
    isSameKey: Buffer.from(publicKey, 'base64url').equals(
      Buffer.from(ctx.client.publicKey, 'base64url'),
    ),
    result,
  }).toMatchObject({
    isSameKey: true,
    result: { kind: 'refused', refusal: { kind: 'bad-key' } },
  });
});

test('it refuses to lock a secret that a request carries, also under the lock of another', async () => {
  const ctx = await startGateHost();
  const ref = await ctx.lockDoor();

  await ctx.keepGateKey(ref);

  const kept = await ctx.readKept();

  expect(kept).toMatchObject([{ label: 'door', isLocked: true }]);
});

test('it refuses to lock a value that nixie makes for a request', async () => {
  const ctx = await startGateHost();
  const ref = await ctx.lockDoor();

  await ctx.keepGateKey(ref, 'shed.make-gate-key');

  const kept = await ctx.readKept();

  expect(kept.map((secret) => secret.label)).toStrictEqual(['door']);
});

test('it refuses to let a request carry a secret that is locked, and leaves its sites', async () => {
  const ctx = await startGateHost();
  const ref = await ctx.lockDoor();
  const sent = await ctx.sendDoor(ref);
  const kept = await ctx.readKept();

  expect({ sent: sent.kind, kept }).toStrictEqual({
    sent: 'failed',
    kept: [
      {
        label: 'door',
        isLocked: true,
        sites: { origins: ['https://shed.test'], methods: [], placement: { kind: 'typed' } },
      },
    ],
  });
});

test('it refuses to open a locked secret and keeps it while the distribution leaves the vault out, and opens it once the vault is back', async () => {
  const ctx = await setupTest();

  ctx.live.add('fern');

  await ctx.setUp(ctx.client, 'fern', 'code-moss');

  const ref = await ctx.put('sow-deep-at-dawn');

  await ctx.lock([ref]);

  const without = await ctx.restartWithoutVault();
  const refused = await without.act('secrets.reveal', { ref });
  const read = await ctx.readLockedCount();

  await ctx.restart();

  const revealed = await ctx.actWithTap(ctx.client, 'fern', 'secrets.reveal', { ref });

  expect({ refused, read, revealed: revealed.result }).toMatchObject({
    refused: {
      kind: 'refused',
      sentence: 'nixie has no secret there that it can show.',
    },
    read: 1,
    revealed: { kind: 'done', value: { value: 'sow-deep-at-dawn' } },
  });
});

test('it lets nobody forget a part of a lock from outside the vault', async () => {
  const ctx = await setupTest();

  ctx.live.add('fern');

  await ctx.setUp(ctx.client, 'fern', 'code-moss');

  const ref = await ctx.put('sow-deep-at-dawn');

  await ctx.lock([ref]);

  const forgotten = await ctx.forgetLockParts(ctx.you);
  const revealed = await ctx.actWithTap(ctx.client, 'fern', 'secrets.reveal', { ref });

  expect({ forgotten, revealed: revealed.result }).toMatchObject({
    forgotten: ['refused', 'refused', 'refused', 'refused'],
    revealed: { kind: 'done', value: { value: 'sow-deep-at-dawn' } },
  });
});

test('it refuses to forget lock parts while the vault is absent and opens the secret after reinstall', async () => {
  const ctx = await setupTest();

  ctx.live.add('fern');

  await ctx.setUp(ctx.client, 'fern', 'code-moss');

  const ref = await ctx.put('sow-deep-at-dawn');

  await ctx.lock([ref]);

  const without = await ctx.restartWithoutVault();
  const forgotten = await ctx.forgetLockParts(without);
  const next = await ctx.restart();
  const withoutTap = await next.act('secrets.reveal', { ref });
  const revealed = await ctx.actWithTap(ctx.client, 'fern', 'secrets.reveal', { ref });
  const parts = await ctx.readPairRows();
  const keys = await ctx.readLockKeyCount();
  const locked = await ctx.readLockedCount();

  expect({
    forgotten,
    withoutTap: withoutTap.kind,
    revealed: revealed.result,
    parts,
    keys,
    locked,
  }).toMatchObject({
    forgotten: ['refused', 'refused', 'refused', 'refused'],
    withoutTap: 'refused',
    revealed: { kind: 'done', value: { value: 'sow-deep-at-dawn' } },
    parts: { pairs: 1, recovery: 1, copies: 1 },
    keys: 1,
    locked: 1,
  });
});

test('it refuses to lock a secret when the only passkey with a copy ended unheard', async () => {
  const ctx = await setupTest();

  ctx.live.add('fern');

  await ctx.setUp(ctx.client, 'fern', 'code-moss');

  const ref = await ctx.put('sow-deep-at-dawn');

  ctx.live.delete('fern');

  const locked = await ctx.you.act('safe.lock', { refs: [ref] });
  const view = await ctx.readView();

  expect({
    locked: locked.kind,
    copies: view.copies,
    sealed: await ctx.readLockedCount(),
  }).toStrictEqual({
    locked: 'failed',
    copies: [],
    sealed: 0,
  });
});

test('it forgets the copy of a passkey that ended unheard, and keeps the recovery copy while a secret is locked', async () => {
  const ctx = await setupTest();

  ctx.live.add('fern');

  await ctx.setUp(ctx.client, 'fern', 'code-moss');

  const ref = await ctx.put('sow-deep-at-dawn');

  await ctx.lock([ref]);

  ctx.live.delete('fern');

  await ctx.testHost.runWorker('vault.end-idle-pair');

  const rows = await ctx.readPairRows();

  expect(rows).toStrictEqual({ pairs: 1, recovery: 1, copies: 0 });
});

test('it keeps the copy of a passkey that nixie holds no record of', async () => {
  const ctx = await setupTest();

  ctx.live.add('fern');

  await ctx.setUp(ctx.client, 'fern', 'code-moss');

  ctx.live.delete('fern');
  ctx.unread.add('fern');

  await ctx.testHost.runWorker('vault.end-idle-pair');

  const rows = await ctx.readPairRows();

  expect(rows).toStrictEqual({ pairs: 1, recovery: 1, copies: 1 });
});

test('it lets you set up locks again at once when the only passkey with a copy ended unheard and nothing is locked', async () => {
  const ctx = await setupTest();

  ctx.live.add('fern');

  await ctx.setUp(ctx.client, 'fern', 'code-moss');

  ctx.live.delete('fern');
  ctx.live.add('reed');

  const again = await ctx.setUp(createTestLockClient(), 'reed', 'code-reed');

  expect(again.kind).toBe('done');
});

test.each([
  { named: 'a secret of another feature', lockWith: 'mail/account/none' },
  { named: 'an entry that the vault does not keep', lockWith: 'vault/entry/none' },
])('it refuses to keep a new secret under the lock of $named', async (row) => {
  const ctx = await setupTest();

  const kept = await ctx.you.act('safe.put', {
    value: 'water-at-dusk',
    label: 'shed',
    lockWith: row.lockWith,
  });

  const everything = await ctx.readEverything();

  expect({ kept: kept.kind, isStored: everything.includes('water-at-dusk') }).toStrictEqual({
    kept: 'failed',
    isStored: false,
  });
});

test('it refuses to keep a new key pair under the lock of another, and keeps none open', async () => {
  const ctx = await setupTest();

  ctx.live.add('fern');

  await ctx.setUp(ctx.client, 'fern', 'code-moss');

  const ref = await ctx.put('sow-deep-at-dawn');
  const lockID = await ctx.lock([ref]);
  const actionID = await ctx.askUnlock(ref);

  await ctx.holdKey(ctx.client, 'fern', actionID, ref);

  const put = ctx.putUnder({ make: 'key-pair', label: 'gate' }, ref, actionID);

  await expect(put).rejects.toThrow('a key pair can’t be locked');

  const kept = await ctx.listKept();

  expect(kept).toStrictEqual([{ label: 'shed', keyID: lockID }]);
});

test('it refuses to keep a new key pair with the lock of a secret that is open', async () => {
  const ctx = await setupTest();
  const ref = await ctx.put('sow-deep-at-dawn');

  const put = ctx.putUnder({ make: 'key-pair', label: 'gate' }, ref);

  await expect(put).rejects.toThrow('a key pair can’t be locked');

  const kept = await ctx.listKept();

  expect(kept).toStrictEqual([{ label: 'shed', keyID: null }]);
});

test('it takes no lock for a new key pair in its types', () => {
  expectTypeOf<Vault['entries']['put']>().not.toExtend<
    (
      tx: PutTx,
      secret: Extract<PutSecret, { make: 'key-pair' }>,
      lockWith: string,
    ) => Promise<PutResult>
  >();
});

test.each([
  {
    named: 'password that nixie makes',
    secret: {
      make: {},
      label: 'gate',
      sites: { origins: ['https://shed.test'], methods: [], placement: { kind: 'typed' } },
    },
  },
  {
    named: 'card',
    secret: {
      value: '{"number":"4242424242424242"}',
      label: 'gate',
      sites: {
        approvedByAction: true,
        placement: { kind: 'typed', parts: { number: { hide: 'as-text' } } },
      },
    },
  },
] as const)('it locks a new $named under the lock of another', async (row) => {
  const ctx = await setupTest();

  ctx.live.add('fern');

  await ctx.setUp(ctx.client, 'fern', 'code-moss');

  const ref = await ctx.put('sow-deep-at-dawn');
  const lockID = await ctx.lock([ref]);
  const actionID = await ctx.askUnlock(ref);

  await ctx.holdKey(ctx.client, 'fern', actionID, ref);
  await ctx.putUnder(row.secret, ref, actionID);

  const kept = await ctx.listKept();

  expect(kept).toStrictEqual([
    { label: 'shed', keyID: lockID },
    { label: 'gate', keyID: lockID },
  ]);
});

test('it refuses to change a secret under the lock of another', async () => {
  const ctx = await setupTest();
  const ref = await ctx.put('sow-deep-at-dawn');

  const changed = ctx.testHost.host.writePorts((wired) =>
    ctx.vault.entries.put({ wired }, { ref, value: 'water-at-dusk' }, ref),
  );

  await expect(changed).rejects.toThrow('a secret that you change keeps its own lock');
});

test('#canHoldSecret says yes to every event of the vault, and no to any other', async () => {
  const ctx = await setupTest();

  ctx.live.add('fern');

  await ctx.setUp(ctx.client, 'fern', 'code-moss');

  const events = await ctx.testHost.readOpenedLog();

  const held = events
    .map((event) => event.envelope)
    .filter((event) => ctx.vault.canHoldSecret(event));

  expect(new Set(held.map((event) => event.kind))).toStrictEqual(
    new Set(['vault.lock-set-up', 'vault.recovery-copy-set', 'vault.lock-copy-added']),
  );

  expect(ctx.vault.canHoldSecret({ kind: 'garden.planted' })).toBe(false);
});

test('#readPasskeyNeeds names the last live passkey that opens your locks, also beside one that ended unheard', async () => {
  const ctx = await setupTest();

  ctx.live.add('fern').add('reed');

  await ctx.setUp(ctx.client, 'fern', 'code-moss');

  const ref = await ctx.put('sow-deep-at-dawn');

  await ctx.lock([ref]);

  const view = await ctx.readView();

  await ctx.you.act('vault.add-lock-copy', {
    publicKeyDigest: view.publicKeyDigest,
    passkeyID: 'reed',
    copy: ctx.client.sealCopy(
      ctx.client.privateKey,
      { kind: 'passkey', passkeyID: 'reed' },
      view.salt,
    ),
  });

  const both = await ctx.readPasskeyNeeds('fern');

  ctx.live.delete('reed');

  expect([both, await ctx.readPasskeyNeeds('fern')]).toStrictEqual([[], ['1 locked secret']]);
});
