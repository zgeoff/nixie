import { expect, test } from 'bun:test';
import { waitFor } from '@zgeoff/testing';
import { z } from 'zod';
import { done } from '../authoring/done.ts';
import { meaning } from '../authoring/meaning.ts';
import { refuse } from '../authoring/refuse.ts';
import { SendRefusedError } from '../authoring/send-refused-error.ts';
import { defineFeature } from '../feature-kit/define-feature.ts';
import { startTestHost } from '../test-utils/start-test-host.ts';
import type { PolicyInput } from '../types.ts';

interface PostTables {
  readonly post_items: { item_id: string; event_id: string; url: string };
}

// A stand-in for the outside: each URL or address answers as the test sets it.
interface Outside {
  answer: (request: string, attempt: number, signal: AbortSignal) => Promise<OutsideAnswer>;
  readonly asked: string[];
}

type OutsideAnswer =
  | { readonly kind: 'page'; readonly text: string }
  | { readonly kind: 'moved'; readonly to: string }
  | { readonly kind: 'total-changed'; readonly total: string }
  | { readonly kind: 'ok'; readonly id: string };

const refusal = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('moved'), to: z.string() }),
  z.object({ kind: z.literal('total-changed'), pageTotal: z.string() }),
  z.object({ kind: z.literal('no-answer') }),
]);

// Acts as web fetch, a mail read and reply, and a payment would, each as one operation.
function buildPost(outside: Outside) {
  const kit = defineFeature<PostTables>()({
    name: 'post',
    subjects: { item: { shortIDPrefix: 'p' }, sent: { shortIDPrefix: 's' } },
    migrations: [
      {
        name: 'create-items',
        up: (db) =>
          db.schema
            .createTable('post_items')
            .addColumn('item_id', 'text', (column) => column.primaryKey())
            .addColumn('event_id', 'text', (column) => column.notNull())
            .addColumn('url', 'text', (column) => column.notNull())
            .execute(),
      },
    ],
  });

  const items = kit.projection({
    name: 'items',
    version: '1',
    kinds: ['post.fetched', 'post.sent'],
    reset: async (db) => {
      await db.deleteFrom('post_items').execute();
    },
    apply: async (db, event) => {
      await db
        .insertInto('post_items')
        .values({
          item_id: event.subject.id,
          event_id: event.eventID,
          url: String(event.clear['url'] ?? ''),
        })
        .execute();
    },
    forget: async (db, event) => {
      await db.deleteFrom('post_items').where('item_id', '=', event.subject.id).execute();
    },
  });

  const goesTo = (id: string) => ({
    changesData: true,
    undoable: false,
    destinations: [{ kind: 'host', id }],
    widensAccess: false,
  });

  const fetchPage = kit.operation({
    description: 'Opens a web page and returns its text.',
    input: z.object({ url: z.string() }),
    output: z.object({ page: meaning.id('post.item'), text: meaning.outsideText() }),
    refusal,
    describeRefusal: () => 'The page could not be opened.',
    impact: (input) => goesTo(new URL(input.url).host),
    describe: (input) => ({ sentence: `Open ${input.url}`, fields: [] }),
    apply: (tx, input) => tx.send({ url: input.url }),
    send: {
      intent: z.object({ url: z.string() }),
      attempt: (intent, context) => {
        outside.asked.push(intent.url);

        return outside.answer(intent.url, context.attempt, context.signal);
      },
      retry: { kind: 'repeatable' },
      waitMs: 30_000,
      record: async (tx, intent, outcome) => {
        if (outcome.kind !== 'done') {
          return;
        }

        if (outcome.sent?.kind === 'moved') {
          return refuse({ kind: 'moved' as const, to: outcome.sent.to });
        }

        if (outcome.sent?.kind !== 'page') {
          return refuse({ kind: 'no-answer' as const });
        }

        const page = tx.newSubject('post.item');

        await tx.append({
          kind: 'post.fetched',
          subject: page,
          clear: { url: intent.url },
          payload: { text: outcome.sent.text },
        });

        return done({ page: page.id, text: outcome.sent.text });
      },
    },
  });

  // Names the saved mail, so the rules read who it goes to from the store.
  const reply = kit.operation({
    description: 'Replies to a saved mail.',
    input: z.object({ to: meaning.id('post.item'), text: z.string() }),
    output: z.object({ sent: meaning.id('post.sent') }),
    impact: async (input, tx) => {
      const row = await tx.db
        .selectFrom('post_items')
        .select('url')
        .where('item_id', '=', input.to)
        .executeTakeFirstOrThrow();

      return goesTo(row.url);
    },
    describe: (input) => ({ sentence: 'Reply', fields: [{ label: 'Text', value: input.text }] }),
    apply: (tx, input) => tx.send({ text: input.text }),
    send: {
      intent: z.object({ text: z.string() }),
      attempt: (intent, context) => outside.answer(intent.text, context.attempt, context.signal),
      retry: { kind: 'with-key', windowMs: 86_400_000 },
      waitMs: 5000,
      record: async (tx, _intent, outcome) => {
        if (outcome.kind !== 'done') {
          return;
        }

        if (outcome.sent?.kind === 'page') {
          throw new Error('the reply came back as a page');
        }

        const sent = tx.newSubject('post.sent');

        await tx.append({ kind: 'post.sent', subject: sent, clear: {}, payload: {} });

        return done({ sent: sent.id });
      },
    },
  });

  const pay = kit.operation({
    description: 'Pays what the page shows.',
    input: z.object({ total: z.string() }),
    output: z.object({ status: z.enum(['paid', 'unconfirmed']) }),
    refusal,
    describeRefusal: (value) =>
      value.kind === 'total-changed' ? `The total is now ${value.pageTotal}.` : 'Nothing was paid.',
    impact: () => goesTo('shop.test'),
    describe: (input) => ({ sentence: `Pay ${input.total}`, fields: [] }),
    apply: (tx, input) => tx.send({ total: input.total }),
    send: {
      intent: z.object({ total: z.string() }),
      attempt: (intent, context) => outside.answer(intent.total, context.attempt, context.signal),
      retry: { kind: 'never' },
      waitMs: 30_000,
      record: (_tx, _intent, outcome) => {
        if (outcome.kind !== 'done') {
          return Promise.resolve();
        }

        return Promise.resolve(
          outcome.sent?.kind === 'total-changed'
            ? refuse({ kind: 'total-changed' as const, pageTotal: outcome.sent.total })
            : done({
                status: outcome.sent === null ? ('unconfirmed' as const) : ('paid' as const),
              }),
        );
      },
    },
  });

  return kit.feature({
    projections: [items],
    operations: { 'post.fetch': fetchPage, 'post.reply': reply, 'post.pay': pay },
  });
}

async function setupTest() {
  const outside: Outside = {
    answer: () => Promise.reject(new Error('the test set no answer')),
    asked: [],
  };

  const judged: PolicyInput[] = [];
  const post = buildPost(outside);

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
    buildPost: () => buildPost(outside),
    you: testHost.capability(['post.fetch', 'post.reply', 'post.pay', 'kernel.forget']),
    readNotices: () => testHost.notices.map((notice) => notice.result.kind),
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
  await ctx.clock.advance(60_000);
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

  await ctx.clock.advance(30_000);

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

  ctx.outside.answer = () => Promise.reject(new SendRefusedError('the page is gone'));

  const result = await ctx.you.act('post.fetch', { url: 'https://garden.test/peas' });

  expect(result).toMatchObject({
    kind: 'sent',
    outcome: { kind: 'failed', reason: 'the page is gone' },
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

  ctx.outside.answer = () => Promise.resolve({ kind: 'ok', id: 'm-1' });

  const sent = await ctx.you.act('post.reply', {
    to: mail.kind === 'done' ? mail.value.page : expect.unreachable(),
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

  void ctx.you.act('post.fetch', { url: 'https://garden.test/peas' }).catch(() => null);

  await waitFor(() => {
    expect(ctx.outside.asked).toHaveLength(1);
  });

  ctx.outside.answer = () => Promise.resolve({ kind: 'page', text: 'Sow in April' });

  const restarted = await ctx.restart([ctx.buildPost()]);

  await waitFor(async () => {
    await restarted.clock.advance(60_000);

    expect(restarted.notices.map((notice) => notice.result.kind)).toStrictEqual(['done']);
  });

  expect(ctx.outside.asked).toHaveLength(2);
});

test('it erases the result that showed a page when the page is forgotten', async () => {
  const ctx = await setupTest();

  ctx.outside.answer = () => Promise.resolve({ kind: 'page', text: 'Sow in April' });

  const result = await ctx.you.act('post.fetch', { url: 'https://garden.test/peas' });

  const page = result.kind === 'done' ? result.value.page : expect.unreachable();
  const actionID = result.kind === 'done' ? result.actionID : expect.unreachable();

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

test('it counts an answer it could not record as unknown', async () => {
  const ctx = await setupTest();

  ctx.outside.answer = () => Promise.resolve({ kind: 'page', text: 'Are you coming?' });

  const mail = await ctx.you.act('post.fetch', { url: 'https://garden.test/mail' });
  const to = mail.kind === 'done' ? mail.value.page : expect.unreachable();

  // The reply retries with its key, so it ends only after the third unknown outcome in a row.
  const acting = ctx.you.act('post.reply', { to, text: 'Yes' }, { waitForOutcomeMs: 10_000_000 });

  const replied = { result: await Promise.race([acting, advanceUntil(ctx.clock, acting)]) };

  expect(replied.result).toMatchObject({ kind: 'sent', outcome: { kind: 'unknown', attempts: 3 } });
});

async function advanceUntil<T>(
  clock: { readonly advance: (ms: number) => void },
  done: Promise<T>,
): Promise<T> {
  const state = { isOver: false };

  void done.finally(() => {
    state.isOver = true;
  });

  while (!state.isOver) {
    clock.advance(1000);
    await Bun.sleep(1);
  }

  return done;
}
