import { expect, test } from 'bun:test';
import { waitFor } from '@zgeoff/testing';
import { z } from 'zod';
import { defineFeature } from '../../feature-kit/define-feature.ts';
import { KERNEL_OWNER } from '../../schema/kernel-owner.ts';
import { startTestHost } from '../../test-utils/start-test-host.ts';
import type { AttemptContext, SendTimes } from '../../types.ts';

interface PostTables {
  readonly post_tokens: { token_id: string; value: string };
}

async function setupTest() {
  const kit = defineFeature<PostTables>()({
    name: 'post',
    subjects: { token: { shortIDPrefix: 'tok', forget: 'plain' } },
    migrations: [
      {
        name: 'create-tokens',
        up: (db) =>
          db.schema
            .createTable('post_tokens')
            .addColumn('token_id', 'text', (column) => column.primaryKey())
            .addColumn('value', 'text', (column) => column.notNull())
            .execute(),
      },
    ],
  });

  const tokens = kit.projection({
    name: 'tokens',
    version: 1,
    kinds: ['post.token-set'],
    reset: async (db) => {
      await db.deleteFrom('post_tokens').execute();
    },
    apply: async (db, event) => {
      const value = z.object({ value: z.string() }).parse(event.data).value;

      await db.insertInto('post_tokens').values({ token_id: event.subject.id, value }).execute();
    },
    forget: async (db, event) => {
      await db.deleteFrom('post_tokens').where('token_id', '=', event.subject.id).execute();
    },
  });

  // What each attempt or probe read, and the read it was given, kept to call after it ended.
  const seen: { by: string; values: string[] }[] = [];
  const kept: AttemptContext['read'][] = [];
  const signals: AbortSignal[] = [];
  const writeLate: (() => Promise<string>)[] = [];
  const times: { by: string; times: SendTimes }[] = [];
  const attemptOutcomes: ('sent' | 'cut' | 'cut-after-note')[] = [];

  const deliver = kit.operation({
    description: 'Posts a note with the stored token.',
    input: z.object({ text: z.string() }),
    output: z.null(),
    impact: () => ({
      changesData: false,
      undoable: false,
      destinations: [{ kind: 'service', id: 'test-service' }],
      widensAccess: false,
      uses: [],
      price: 0,
    }),
    describe: (input) => ({ sentence: `Post ${input.text}.`, fields: [] }),
    apply: (tx, input) => tx.send({ text: input.text }),
    send: {
      intent: z.object({ text: z.string() }),
      retry: { kind: 'never' },
      attempt: async (_intent, context) => {
        seen.push({
          by: 'attempt',
          values: await context.read(async (tx) => {
            const rows = await tx.db.selectFrom('post_tokens').select('value').execute();

            return rows.map((row) => row.value);
          }),
        });

        kept.push(context.read);
        signals.push(context.signal);
        writeLate.push(() => context.write(() => Promise.resolve('late')));
        times.push({ by: 'attempt', times: context.times });

        const outcome = attemptOutcomes.shift();

        if (outcome === 'cut-after-note') {
          await context.write((tx) =>
            tx.append({
              kind: 'post.token-set',
              subject: tx.newSubject('post.token'),
              copies: [],
              payload: { value: 'about to post' },
            }),
          );
        }

        if (outcome === 'cut' || outcome === 'cut-after-note') {
          throw new Error('the connection dropped');
        }

        return null;
      },
      probe: async (_intent, context) => {
        times.push({ by: 'probe', times: context.times });

        seen.push({
          by: 'probe',
          values: await context.read(async (tx) => {
            const rows = await tx.db.selectFrom('post_tokens').select('value').execute();

            return rows.map((row) => row.value);
          }),
        });

        return { kind: 'landed', sent: null };
      },
      record: () => Promise.resolve(),
    },
  });

  const post = kit.feature({ operations: { 'post.deliver': deliver }, projections: [tokens] });

  const testHost = await startTestHost({ features: [post] });

  const owner = testHost.capability();

  const readSend = () =>
    testHost.store.withReadTransaction((tx) =>
      KERNEL_OWNER.toTables(tx).selectFrom('kernel_sends').selectAll().executeTakeFirstOrThrow(),
    );

  return {
    ...testHost,
    seen,
    kept,
    signals,
    writeLate,
    times,
    attemptOutcomes,
    setToken: (value: string) =>
      testHost.write(post, async (tx) => {
        await tx.append({
          kind: 'post.token-set',
          subject: tx.newSubject('post.token'),
          copies: [],
          payload: { value },
        });
      }),
    post: (text: string, waitForOutcomeMs: number) =>
      owner.act('post.deliver', { text }, { waitForOutcomeMs }),

    // Waits until the send's committed row holds these values.
    sendReaches: (values: Record<string, unknown>) =>
      waitFor(async () => {
        const send = await readSend();

        expect(send).toMatchObject(values);
      }),
  };
}

test('it lets a send attempt read its own feature tables', async () => {
  const ctx = await setupTest();

  await ctx.setToken('t-north');

  const result = await ctx.post('north', 5000);

  expect({ kind: result.kind, seen: ctx.seen }).toStrictEqual({
    kind: 'sent',
    seen: [{ by: 'attempt', values: ['t-north'] }],
  });
});

test('it refuses a read made after the send attempt ended', async () => {
  const ctx = await setupTest();

  await ctx.setToken('t-north');
  await ctx.post('north', 5000);

  const lateRead = ctx.kept.at(0) ?? (() => Promise.resolve('no read was kept'));

  await expect(lateRead(() => Promise.resolve('late'))).rejects.toThrow(
    /a send attempt of post used the store after it ended/u,
  );
});

test('it aborts the signal of a send attempt once the attempt has ended', async () => {
  const ctx = await setupTest();

  await ctx.post('north', 5000);

  expect(ctx.signals.map((signal) => signal.aborted)).toStrictEqual([true]);
});

test('it lets the probe of an unknown send read its own feature tables', async () => {
  const ctx = await setupTest();

  ctx.attemptOutcomes.push('cut');

  await ctx.setToken('t-north');
  await ctx.post('north', 0);
  await ctx.sendReaches({ state: 'unknown', attempts: 1 });

  ctx.clock.advance(60_000);

  await ctx.sendReaches({ state: 'done' });

  expect(ctx.seen).toStrictEqual([
    { by: 'attempt', values: ['t-north'] },
    { by: 'probe', values: ['t-north'] },
  ]);
});

test('it refuses a write made after the send attempt ended', async () => {
  const ctx = await setupTest();

  await ctx.post('north', 5000);

  const lateWrite = ctx.writeLate.at(0) ?? (() => Promise.resolve('no write was kept'));

  await expect(lateWrite()).rejects.toThrow(
    /a send attempt of post used the store after it ended/u,
  );
});

test('it keeps a note an attempt wrote before it was cut, for the probe to read', async () => {
  const ctx = await setupTest();

  ctx.attemptOutcomes.push('cut-after-note');

  await ctx.post('north', 0);
  await ctx.sendReaches({ state: 'unknown', attempts: 1 });

  ctx.clock.advance(60_000);

  await ctx.sendReaches({ state: 'done' });

  expect(ctx.seen).toStrictEqual([
    { by: 'attempt', values: [] },
    { by: 'probe', values: ['about to post'] },
  ]);
});

test('it tells the attempt and the probe when the send was queued and last began', async () => {
  const ctx = await setupTest();

  const startMs = ctx.clock.now();
  const expected = { queuedAtMs: startMs, approvedAtMs: null, startedAtMs: startMs };

  ctx.attemptOutcomes.push('cut');

  await ctx.post('north', 0);
  await ctx.sendReaches({ state: 'unknown', attempts: 1 });

  ctx.clock.advance(60_000);

  await ctx.sendReaches({ state: 'done' });

  expect(ctx.times).toStrictEqual([
    { by: 'attempt', times: expected },
    { by: 'probe', times: expected },
  ]);
});
