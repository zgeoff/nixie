import { expect, test } from 'bun:test';
import { waitForQuiet } from '@heynixie/kernel/test-utils';
import { waitFor } from '@zgeoff/testing';
import invariant from 'tiny-invariant';
import { startLockHost } from '../test-utils/start-lock-host.ts';
import { createTestLockClient } from './cipher/test-utils/create-test-lock-client.ts';

// A page that asks for two passwords, and a lock that fern's passkey opens.
async function setupTest() {
  const started = await startLockHost();

  const client = createTestLockClient();

  started.browser.goTo('t1', { origin: 'https://shed.test', text: 'In as {E1}' });
  started.live.add('fern');

  await started.setUp(client, 'fern', 'code-moss');

  return {
    ...started,
    client,

    // Signs in with one tap, and gives what that came to.
    signIn: async (refs: readonly string[]) => {
      const actionID = await started.signInWithTap(client, 'fern', refs);

      invariant(actionID !== null, 'the sign-in started');

      return started.readEnded(actionID);
    },
  };
}

test('it asks for your passkey before it types a locked password, and types it after the tap', async () => {
  const ctx = await setupTest();
  const ref = await ctx.put('sow-deep-at-dawn');

  await ctx.lock([ref]);
  await ctx.you.act('safe.sign-in', { refs: [ref] });

  const approval = await ctx.readApproval();

  const before = [...ctx.browser.typed];

  await ctx.actWithTap(ctx.client, 'fern', 'kernel.answer', approval);

  await waitFor(() => {
    expect(ctx.browser.typed).toHaveLength(1);
  });

  const everything = await ctx.readEverything();

  expect({
    before,
    typed: ctx.browser.typed,
    isKept: everything.includes('sow-deep-at-dawn'),
  }).toStrictEqual({
    before: [],
    typed: [{ control: 'E1', value: 'sow-deep-at-dawn' }],
    isKept: false,
  });
});

test('it types two passwords of one lock with the key of one tap', async () => {
  const ctx = await setupTest();
  const first = await ctx.put('sow-deep-at-dawn');
  const second = await ctx.put('water-the-beans');

  await ctx.lock([first, second]);

  const ended = await ctx.signIn([first, second]);

  expect({ ended, typed: ctx.browser.typed }).toMatchObject({
    ended: { value: { line: 'filled' } },
    typed: [
      { control: 'E1', value: 'sow-deep-at-dawn' },
      { control: 'E2', value: 'water-the-beans' },
    ],
  });
});

test('it types a locked password beside one that is not locked', async () => {
  const ctx = await setupTest();
  const locked = await ctx.put('sow-deep-at-dawn');
  const open = await ctx.put('water-the-beans');

  await ctx.lock([locked]);

  const ended = await ctx.signIn([locked, open]);

  expect({ ended, typed: ctx.browser.typed }).toMatchObject({
    ended: { value: { line: 'filled' } },
    typed: [
      { control: 'E1', value: 'sow-deep-at-dawn' },
      { control: 'E2', value: 'water-the-beans' },
    ],
  });
});

test('it scrubs an opened password only while it is on the page', async () => {
  const ctx = await setupTest();
  const ref = await ctx.put('sow-deep-at-dawn');

  await ctx.lock([ref]);
  await ctx.signIn([ref]);

  const onPage = ctx.service.scrubText('sow-deep-at-dawn');

  ctx.browser.goTo('t1', { origin: 'https://shed.test', text: 'Goodbye' });

  await waitForQuiet();

  expect([onPage, ctx.service.scrubText('sow-deep-at-dawn')]).toStrictEqual([
    '[secret removed]',
    'sow-deep-at-dawn',
  ]);
});

test('it opens nothing for a page at another site', async () => {
  const ctx = await setupTest();
  const ref = await ctx.put('sow-deep-at-dawn');

  await ctx.lock([ref]);

  ctx.browser.goTo('t1', { origin: 'https://evil.test', text: 'In as {E1}' });

  const ended = await ctx.signIn([ref]);

  expect({ ended, typed: ctx.browser.typed }).toMatchObject({
    ended: { value: { line: 'stopped' } },
    typed: [],
  });
});

test('it opens a locked password once for one tap, so a second fill of the attempt asks you', async () => {
  const ctx = await setupTest();
  const ref = await ctx.put('sow-deep-at-dawn');

  await ctx.lock([ref]);

  ctx.setFillTwice();

  await ctx.signInWithTap(ctx.client, 'fern', [ref]);

  const approval = await ctx.readApproval();

  expect({ approval, typed: ctx.browser.typed.length }).toMatchObject({
    approval: { choice: 'approve' },
    typed: 1,
  });
});

test('it types nothing that is under two locks, because a tap opens one', async () => {
  const ctx = await setupTest();
  const first = await ctx.put('sow-deep-at-dawn');
  const second = await ctx.put('water-the-beans');

  await ctx.lock([first]);
  await ctx.lock([second]);

  const asked = await ctx.you.act('safe.sign-in', { refs: [first, second] });

  invariant(asked.kind === 'sending', asked.kind);

  const ended = await ctx.readEnded(asked.actionID);

  expect({ ended, typed: ctx.browser.typed }).toMatchObject({
    ended: {
      kind: 'sent',
      outcome: { kind: 'failed', reason: expect.stringContaining('one tap opens one lock') },
    },
    typed: [],
  });
});

test('it types nothing when a sign-in opens a secret of the lock that it does not name', async () => {
  const ctx = await setupTest();
  const named = await ctx.put('sow-deep-at-dawn');
  const other = await ctx.put('rake-the-gravel');

  await ctx.lock([named, other]);

  ctx.unnamed.add(other);

  const ended = await ctx.signIn([named, other]);

  expect({ ended, typed: ctx.browser.typed }).toStrictEqual({
    ended: {
      kind: 'sent',
      actionID: expect.any(String),
      outcome: { kind: 'failed', reason: 'this action does not say that it opens that secret' },
      sources: [],
    },
    typed: [],
  });
});

test('it asks again after a pause and a resume dropped the key of a sign-in that waits', async () => {
  const ctx = await setupTest();
  const ref = await ctx.put('sow-deep-at-dawn');

  await ctx.lock([ref]);

  const actionID = await ctx.askSignIn([ref]);
  const approval = await ctx.readApproval();
  const held = await ctx.holdKey(ctx.client, 'fern', actionID, ref);

  ctx.clock.advance(1000);

  await ctx.holdTask();

  ctx.clock.advance(1000);

  await ctx.releaseTask();
  await ctx.you.act('kernel.answer', approval);

  const again = await waitFor(async () => {
    const next = await ctx.readApproval();

    expect(next.questionID).not.toBe(approval.questionID);

    return next;
  });

  expect({ held, again, typed: ctx.browser.typed }).toMatchObject({
    held: { kind: 'ran' },
    again: { choice: 'approve' },
    typed: [],
  });
});

test('it types a password whose key a waiting sign-in still holds', async () => {
  const ctx = await setupTest();
  const ref = await ctx.put('sow-deep-at-dawn');

  await ctx.lock([ref]);

  const actionID = await ctx.askSignIn([ref]);
  const approval = await ctx.readApproval();

  await ctx.holdKey(ctx.client, 'fern', actionID, ref);
  await ctx.you.act('kernel.answer', approval);

  await waitFor(() => {
    expect(ctx.browser.typed).toStrictEqual([{ control: 'E1', value: 'sow-deep-at-dawn' }]);
  });
});

test('it asks again after a restart dropped the key of a sign-in that waits', async () => {
  const ctx = await setupTest();
  const ref = await ctx.put('sow-deep-at-dawn');

  await ctx.lock([ref]);

  const actionID = await ctx.askSignIn([ref]);
  const approval = await ctx.readApproval();

  await ctx.holdKey(ctx.client, 'fern', actionID, ref);

  const you = await ctx.restart();

  await you.act('kernel.answer', approval);

  await waitFor(async () => {
    const open = await you.act('kernel.questions', { state: 'open' });

    expect({ open, typed: ctx.browser.typed }).toMatchObject({
      open: { kind: 'done', value: [{ description: { kind: 'drawn' } }] },
      typed: [],
    });
  });
});
