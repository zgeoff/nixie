import { expect, test } from 'bun:test';
import { waitFor } from '@zgeoff/testing';
import invariant from 'tiny-invariant';
import { z } from 'zod';
import { done } from '../authoring/done.ts';
import { SendRefusedError } from '../authoring/send-refused-error.ts';
import { defineFeature } from '../feature-kit/define-feature.ts';
import { KERNEL_OWNER } from '../schema/kernel-owner.ts';
import { buildTestPost } from '../sends/test-utils/build-test-post.ts';
import type { Outside, OutsideAnswer } from '../sends/test-utils/build-test-post.ts';
import { startTestHost } from '../test-utils/start-test-host.ts';
import type { PolicyInput } from '../types.ts';

async function setupTest() {
  const outside: Outside = {
    answer: () => Promise.reject(new Error('the test set no answer')),
    asked: [],
  };

  const judged: PolicyInput[] = [];
  const post = buildTestPost(outside);

  const testHost = await startTestHost({
    features: [post],
    workers: 'running',
    policy: (_wired, input) => {
      judged.push(input);

      const blocked = input.impact.destinations.some((place) => place.id === 'blocked.test');

      return Promise.resolve({
        kind: blocked ? 'deny' : 'allow',
        reason: { text: blocked ? 'that site is blocked' : 'fine', credits: [] },
      });
    },
  });

  return {
    ...testHost,
    outside,
    judged,
    post,
    buildPost: () => buildTestPost(outside),
    you: testHost.capability([
      'post.fetch',
      'post.quote',
      'post.reply',
      'post.pay',
      'kernel.forget',
      'kernel.questions',
      'kernel.answer',
    ]),
    readNotices: () => testHost.notices.map((notice) => notice.result.kind),
    readSend: () =>
      testHost.store.withReadTransaction((tx) =>
        KERNEL_OWNER.toTables(tx).selectFrom('kernel_sends').selectAll().executeTakeFirstOrThrow(),
      ),
  };
}

test('it returns what came back as the result, in the same call', async () => {
  const ctx = await setupTest();

  ctx.outside.answer = () => Promise.resolve({ kind: 'page', text: 'Sow in April' });

  const result = await ctx.you.act('post.fetch', { url: 'https://garden.test/peas' });

  expect(result).toMatchObject({
    kind: 'done',
    value: { page: expect.any(String), text: 'Sow in April' },
    sources: [{ type: 'post.item', id: expect.any(String) }],
  });
});

test('it tells the thread nothing more once the caller has the answer', async () => {
  const ctx = await setupTest();

  ctx.outside.answer = () => Promise.resolve({ kind: 'page', text: 'Sow in April' });

  await ctx.you.act('post.fetch', { url: 'https://garden.test/peas' });

  ctx.clock.advance(60_000);

  await ctx.runWorker('kernel.due');

  expect(ctx.readNotices()).toStrictEqual([]);
});

test('it answers that the answer is still to come, then tells the thread, when the reply is slow', async () => {
  const ctx = await setupTest();

  const slow = Promise.withResolvers<OutsideAnswer>();

  ctx.outside.answer = () => slow.promise;

  const acting = ctx.you.act('post.fetch', { url: 'https://garden.test/peas' });

  await waitFor(() => {
    expect(ctx.outside.asked).toHaveLength(1);
  });

  ctx.clock.advance(30_000);

  const early = await acting;

  slow.resolve({ kind: 'page', text: 'Sow in April' });

  await waitFor(() => {
    expect(ctx.readNotices()).toStrictEqual(['done']);
  });

  expect([early.kind, 'value' in early, ctx.notices[0]?.result]).toStrictEqual([
    'sending',
    false,
    expect.objectContaining({
      kind: 'done',
      value: expect.objectContaining({ text: 'Sow in April' }),
    }),
  ]);
});

test('it names the key the caller acted under in the late notice', async () => {
  const ctx = await setupTest();

  const slow = Promise.withResolvers<OutsideAnswer>();

  ctx.outside.answer = () => slow.promise;

  const acting = ctx.you.act(
    'post.fetch',
    { url: 'https://garden.test/peas' },
    { once: 'thread-1/call-1' },
  );

  await waitFor(() => {
    expect(ctx.outside.asked).toHaveLength(1);
  });

  ctx.clock.advance(30_000);

  await acting;

  slow.resolve({ kind: 'page', text: 'Sow in April' });

  await waitFor(() => {
    expect(ctx.readNotices()).toStrictEqual(['done']);
  });

  expect(ctx.notices.map((notice) => notice.once)).toStrictEqual(['thread-1/call-1']);
});

test('it refuses with the fields the far side gave', async () => {
  const ctx = await setupTest();

  ctx.outside.answer = () => Promise.resolve({ kind: 'total-changed', total: '12.50 EUR' });

  const result = await ctx.you.act('post.pay', { total: '10.00 EUR' });

  expect(result).toMatchObject({
    kind: 'refused',
    refusal: { kind: 'total-changed', pageTotal: '12.50 EUR' },
    sentence: 'The total is now 12.50 EUR.',
  });
});

test('it reports a send the service refused as failed, with the reason', async () => {
  const ctx = await setupTest();

  ctx.outside.answer = () =>
    Promise.reject(new SendRefusedError('the page is gone', { changed: 'nothing' }));

  const result = await ctx.you.act('post.fetch', { url: 'https://garden.test/peas' });

  expect(result).toMatchObject({
    kind: 'sent',
    outcome: { kind: 'failed', reason: 'the page is gone' },
  });
});

test('it fails a send after five refusals that could clear, asks nobody, and tells the caller', async () => {
  const ctx = await setupTest();

  ctx.outside.answer = () =>
    Promise.reject(new SendRefusedError('busy', { changed: 'nothing', canClear: true }));

  const acting = ctx.you.act(
    'post.fetch',
    { url: 'https://garden.test/peas' },
    { waitForOutcomeMs: 1 },
  );

  await waitFor(async () => {
    ctx.clock.advance(1_800_000);

    const ended = await ctx.readSend();

    expect(ended.state).toBe('failed');
  });

  await acting;

  await waitFor(() => {
    expect(ctx.notices).toHaveLength(1);
  });

  const listed = await ctx.you.act('kernel.questions', { state: 'open' });

  invariant(listed.kind === 'done', `the questions read ended ${listed.kind}`);

  expect({
    asked: ctx.outside.asked.length,
    questions: listed.value,
    notices: ctx.notices.map((notice) => notice.result),
  }).toMatchObject({
    asked: 5,
    questions: [],
    notices: [
      {
        kind: 'sent',
        outcome: { kind: 'failed', reason: 'it kept failing and ran out of retries: busy' },
      },
    ],
  });
});

test('it asks the rules about the new site when the caller follows a redirect', async () => {
  const ctx = await setupTest();

  ctx.outside.answer = () => Promise.resolve({ kind: 'moved', to: 'https://blocked.test/peas' });

  const moved = await ctx.you.act('post.fetch', { url: 'https://garden.test/peas' });
  const followed = await ctx.you.act('post.fetch', { url: 'https://blocked.test/peas' });

  expect([moved.kind, followed.kind, ctx.outside.asked]).toStrictEqual([
    'refused',
    'denied',
    ['https://garden.test/peas'],
  ]);
});

test('it returns the ID that the record step minted for a reply', async () => {
  const ctx = await setupTest();

  ctx.outside.answer = () => Promise.resolve({ kind: 'page', text: 'Are you coming?' });

  const mail = await ctx.you.act('post.fetch', { url: 'https://garden.test/mail' });

  invariant(mail.kind === 'done', `the read ended ${mail.kind}`);

  ctx.outside.answer = () => Promise.resolve({ kind: 'ok', id: 'm-1' });

  const sent = await ctx.you.act('post.reply', {
    to: mail.value.page,
    text: 'Yes',
  });

  expect(sent).toMatchObject({ kind: 'done', value: { sent: expect.any(String) } });
});

test('it reads again after a restart cut the attempt, and tells the thread', async () => {
  const ctx = await setupTest();

  ctx.outside.answer = (_request, _attempt, signal) => {
    const cut = Promise.withResolvers<OutsideAnswer>();

    signal.addEventListener('abort', () => {
      cut.reject(new Error('cut off'));
    });

    return cut.promise;
  };

  const cut = Promise.allSettled([ctx.you.act('post.fetch', { url: 'https://garden.test/peas' })]);

  await waitFor(() => {
    expect(ctx.outside.asked).toHaveLength(1);
  });

  ctx.outside.answer = () => Promise.resolve({ kind: 'page', text: 'Sow in April' });

  const restarted = await ctx.restart([ctx.buildPost()]);

  await waitFor(() => {
    restarted.clock.advance(60_000);

    expect(restarted.notices.map((notice) => notice.result.kind)).toStrictEqual(['done']);
  });

  await cut;

  expect(ctx.outside.asked).toHaveLength(2);
});

test('it erases the result that showed a page when the page is forgotten', async () => {
  const ctx = await setupTest();

  ctx.outside.answer = () => Promise.resolve({ kind: 'page', text: 'Sow in April' });

  const result = await ctx.you.act('post.fetch', { url: 'https://garden.test/peas' });

  invariant(result.kind === 'done', `the fetch ended ${result.kind}`);

  const page = result.value.page;
  const actionID = result.actionID;

  const forgotten = await ctx.you.act('kernel.forget', {
    subject: { type: 'post.item', id: page },
  });

  const payloads = await ctx.readActionPayloads(actionID);
  const outcomes = await ctx.readKindPayloads('kernel.send-outcome');

  expect([
    forgotten.kind === 'done' && forgotten.value.erasedResults,
    payloads.settled?.kind,
    JSON.stringify(outcomes).includes('Sow in April'),
  ]).toStrictEqual([1, 'erased', false]);
});

test('it erases a result that rests on what the record step read when that is forgotten', async () => {
  const ctx = await setupTest();

  ctx.outside.answer = () => Promise.resolve({ kind: 'page', text: 'Sow in April' });

  const fetched = await ctx.you.act('post.fetch', { url: 'https://garden.test/peas' });

  invariant(fetched.kind === 'done', `the fetch ended ${fetched.kind}`);

  ctx.outside.answer = () => Promise.resolve({ kind: 'ok', id: 'unchanged' });

  const quoted = await ctx.you.act('post.quote', { url: 'https://garden.test/peas' });

  invariant(quoted.kind === 'done', `the quote ended ${quoted.kind}`);

  await ctx.you.act('kernel.forget', { subject: { type: 'post.item', id: fetched.value.page } });

  const payloads = await ctx.readActionPayloads(quoted.actionID);

  expect({ text: quoted.value.text, settled: payloads.settled?.kind }).toStrictEqual({
    text: 'Sow in April',
    settled: 'erased',
  });
});

test('it counts an answer it could not record as unknown', async () => {
  const ctx = await setupTest();

  ctx.outside.answer = () => Promise.resolve({ kind: 'page', text: 'Are you coming?' });

  const mail = await ctx.you.act('post.fetch', { url: 'https://garden.test/mail' });

  invariant(mail.kind === 'done', `the read ended ${mail.kind}`);

  // The reply retries with its key, so it ends only after the third unknown outcome in a row.
  void ctx.you.act('post.reply', { to: mail.value.page, text: 'Yes' }, { waitForOutcomeMs: 1 });

  await waitFor(() => {
    ctx.clock.advance(60_000);

    expect(ctx.notices.map((notice) => notice.result)).toMatchObject([
      { kind: 'sent', outcome: { kind: 'unknown', attempts: 3 } },
    ]);
  });
});

test('it fails an apply that sends and returns a value of its own', async () => {
  const kit = defineFeature<object>()({ name: 'club', subjects: {}, migrations: [] });

  const club = kit.feature({
    operations: {
      'club.post': kit.operation({
        description: 'Posts a note to the club.',
        input: z.object({}),
        output: z.null(),
        impact: () => ({
          changesData: false,
          undoable: false,
          destinations: [{ kind: 'service', id: 'club' }],
          widensAccess: false,
          uses: [],
          price: 0,
        }),
        describe: () => ({ sentence: 'Post to the club.', fields: [] }),
        apply: (tx) => {
          tx.send({});

          return done(null);
        },
        send: {
          intent: z.object({}),
          attempt: () => Promise.resolve(null),
          retry: { kind: 'never' },
          record: () => Promise.resolve(),
        },
      }),
    },
  });

  const testHost = await startTestHost({ features: [club] });
  const result = await testHost.capability().act('club.post', {});

  expect(result).toMatchObject({
    kind: 'failed',
    reason: expect.stringContaining("the result comes from the send's record"),
  });
});
