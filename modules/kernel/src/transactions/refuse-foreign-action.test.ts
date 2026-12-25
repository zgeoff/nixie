import { expect, test } from 'bun:test';
import { toSettledResult } from '@zgeoff/std';
import invariant from 'tiny-invariant';
import { z } from 'zod';
import { done } from '../authoring/done.ts';
import type { SubjectRef } from '../core-tier/types.ts';
import { defineFeature } from '../feature-kit/define-feature.ts';
import { forgetAndReadTraces } from '../test-utils/forget-and-read-traces.ts';
import { startTestHost } from '../test-utils/start-test-host.ts';
import type { ActionResult } from '../types.ts';

async function setupTest() {
  const changes = { changesData: true, undoable: false, destinations: [], widensAccess: false };

  const kit = defineFeature<Record<string, never>>()({
    name: 'garden',
    subjects: { bed: { shortIDPrefix: 'bed', forget: 'plain' } },
    migrations: [],
  });

  const shedKit = defineFeature<Record<string, never>>()({
    name: 'shed',
    subjects: { tool: { shortIDPrefix: 'tol', forget: 'plain' } },
    migrations: [],
  });

  // Declares the threads that work runs in, as another package does.
  const threads = defineFeature<Record<string, never>>()({
    name: 'threads',
    subjects: { thread: { shortIDPrefix: 'thr', forget: 'plain' } },
    migrations: [],
  }).feature({ operations: {} });

  const preparing = {
    started: Promise.withResolvers<undefined>(),
    gate: Promise.withResolvers<undefined>(),
  };

  const words = { input: z.object({ text: z.string() }), output: z.object({ text: z.string() }) };

  const note = kit.operation({
    ...words,
    description: 'Notes a text.',
    impact: () => changes,
    describe: (input) => ({ sentence: `Note ${input.text}.`, fields: [] }),
    apply: (_tx, input) => Promise.resolve(done({ text: input.text })),
  });

  // Waits until the gate opens, whatever its signal says, then gives its text back.
  const ponder = kit.operation({
    ...words,
    description: 'Ponders a text.',
    impact: () => changes,
    describe: (input) => ({ sentence: `Ponder ${input.text}.`, fields: [] }),
    prepare: async () => {
      preparing.started.resolve(undefined);

      await preparing.gate.promise;

      return null;
    },
    apply: (_tx, input) => Promise.resolve(done({ text: input.text })),
  });

  // Gives back the words of one of the garden's own events, so its result draws on that event.
  const recall = kit.operation({
    description: 'Recalls a kept text.',
    input: z.object({ eventID: z.string() }),
    output: z.object({ text: z.string() }),
    impact: () => changes,
    describe: () => ({ sentence: 'Recall a text.', fields: [] }),
    apply: async (tx, input) => {
      const read = await tx.readPayload(input.eventID);

      invariant(read.kind === 'present', 'the kept text is still there');

      return done({ text: z.string().parse(read.payload['text']) });
    },
  });

  const label = shedKit.operation({
    ...words,
    description: 'Labels a tool.',
    impact: () => changes,
    describe: (input) => ({ sentence: `Label ${input.text}.`, fields: [] }),
    apply: (_tx, input) => Promise.resolve(done({ text: input.text })),
  });

  const counts = z.object({ erasedEvents: z.int(), erasedResults: z.int() });

  const erase = kit.operation({
    description: 'Forgets an action.',
    input: z.object({ actionID: z.string() }),
    output: counts,
    impact: () => changes,
    describe: () => ({ sentence: 'Forget an action.', fields: [] }),
    apply: async (tx, input) => {
      const forgotten = await tx.forget({ type: 'kernel.action', id: input.actionID });

      return done({
        erasedEvents: forgotten.erasedEvents,
        erasedResults: forgotten.erasedResults,
      });
    },
  });

  const eraseByPort = kit.port((tx, actionID: string) =>
    tx.forget({ type: 'kernel.action', id: actionID }),
  );

  const eraseItself = kit.operation({
    description: 'Forgets the action that runs.',
    input: z.object({ by: z.enum(['apply', 'port']) }),
    output: z.null(),
    impact: () => changes,
    describe: () => ({ sentence: 'Forget this action.', fields: [] }),
    apply: async (tx, input) => {
      await (input.by === 'port'
        ? eraseByPort(tx.wired, tx.action.id)
        : tx.forget({ type: 'kernel.action', id: tx.action.id }));

      return done(null);
    },
  });

  // Sends a letter, and forgets its own action as it records that the letter went.
  const post = kit.operation({
    description: 'Posts a letter.',
    input: z.object({}),
    output: z.null(),
    impact: () => ({
      ...changes,
      destinations: [{ kind: 'service', id: 'post' }],
      uses: [],
      price: 0,
    }),
    describe: () => ({ sentence: 'Post a letter.', fields: [] }),
    apply: (tx) => tx.send({ actionID: tx.action.id }),
    send: {
      intent: z.object({ actionID: z.string() }),
      retry: { kind: 'never' },
      attempt: () => Promise.resolve('posted'),
      record: async (tx, intent) => {
        const forgotten = await toSettledResult(
          tx.forget({ type: 'kernel.action', id: intent.actionID }),
        );

        await tx.append({
          kind: 'garden.kept',
          subject: tx.newSubject('garden.bed'),
          copies: [],
          payload: {
            text: forgotten.status === 'rejected' ? String(forgotten.reason) : forgotten.status,
          },
        });

        return done(null);
      },
    },
  });

  const garden = kit.feature({
    operations: {
      'garden.note': note,
      'garden.ponder': ponder,
      'garden.recall': recall,
      'garden.erase': erase,
      'garden.erase-itself': eraseItself,
      'garden.post': post,
    },
    projections: [
      kit.projection({
        name: 'kept',
        version: 1,
        kinds: ['garden.kept'],
        reset: () => Promise.resolve(),
        apply: () => Promise.resolve(),
        forget: () => Promise.resolve(),
      }),
    ],
  });

  const shed = shedKit.feature({ operations: { 'shed.label': label } });

  const testHost = await startTestHost({ features: [garden, shed, threads] });

  const inCause = (cause: readonly SubjectRef[]) => testHost.capability(undefined, { cause });

  return {
    ...testHost,
    testHost,
    preparing,
    inCause,
    pickActionID: (result: ActionResult) => {
      invariant('actionID' in result, `only a recorded action has an ID, not ${result.kind}`);

      return result.actionID;
    },
    inThread: (id: string) => inCause([{ type: 'threads.thread', id }]),

    // Keeps a copy of the action's result in an event of the garden's own.
    keepCopy: (actionID: string, text: string) =>
      testHost.write(garden, (tx) =>
        tx.append({
          kind: 'garden.kept',
          subject: tx.newSubject('garden.bed'),
          copies: [{ type: 'kernel.action', id: actionID }],
          payload: { text },
        }),
      ),

    // Asks to forget the first action, then names the second in the same object before the answer.
    forgetAndSwap: (actionID: string, otherID: string) =>
      testHost.write(garden, (tx) => {
        const subject = { type: 'kernel.action' as const, id: actionID };
        const forgetting = tx.forget(subject);

        subject.id = otherID;

        return forgetting;
      }),
    forgetOutsideAnAction: (actionID: string) =>
      testHost.write(garden, (tx) => tx.forget({ type: 'kernel.action', id: actionID })),
  };
}

test.each([
  {
    why: 'shares a thread with the action that forgets',
    noted: { type: 'threads.thread', id: 'thread-1' },
    erasing: { type: 'threads.thread', id: 'thread-1' },
  },
  {
    why: "names one of the feature's own subjects",
    noted: { type: 'garden.bed', id: 'bed-1' },
    erasing: { type: 'threads.thread', id: 'thread-1' },
  },
])(
  'it forgets an action whose cause $why, with each copy and what was drawn from them',
  async (row) => {
    const ctx = await setupTest();
    const noted = await ctx.inCause([row.noted]).act('garden.note', { text: 'tulips by the gate' });

    const actionID = ctx.pickActionID(noted);

    const copy = await ctx.keepCopy(actionID, 'As noted: tulips by the gate');

    await ctx.capability().act('garden.recall', { eventID: copy.eventID });

    const traces = await forgetAndReadTraces(ctx.testHost, {
      words: 'tulips by the gate',
      forget: () => ctx.inCause([row.erasing]).act('garden.erase', { actionID }),
    });

    expect(traces).toStrictEqual({
      before: [
        'log: kernel.action-started',
        'log: kernel.action-described',
        'log: kernel.action-settled',
        'log: garden.kept',
        'log: kernel.action-settled',
      ],
      after: [],
    });
  },
);

test("it forgets another feature's action of the same thread", async () => {
  const ctx = await setupTest();
  const labelled = await ctx.inThread('thread-1').act('shed.label', { text: 'rusty spade' });

  const actionID = ctx.pickActionID(labelled);

  const traces = await forgetAndReadTraces(ctx.testHost, {
    words: 'rusty spade',
    forget: () => ctx.inThread('thread-1').act('garden.erase', { actionID }),
  });

  expect(traces).toStrictEqual({
    before: [
      'log: kernel.action-started',
      'log: kernel.action-described',
      'log: kernel.action-settled',
    ],
    after: [],
  });
});

test.each([
  {
    why: 'its own operation, run in another thread',
    operation: 'garden.note',
    cause: [{ type: 'threads.thread', id: 'thread-2' }],
  },
  {
    why: "another feature's operation, about that feature's subject",
    operation: 'shed.label',
    cause: [{ type: 'shed.tool', id: 'tool-1' }],
  },
  { why: 'its own operation, run for nothing', operation: 'garden.note', cause: [] },
] as const)('it refuses an action of other work and erases nothing: $why', async (row) => {
  const ctx = await setupTest();
  const kept = await ctx.inCause(row.cause).act(row.operation, { text: 'keep the roses' });

  const actionID = ctx.pickActionID(kept);

  const erased = await ctx.inThread('thread-1').act('garden.erase', { actionID });
  const payloads = await ctx.readActionPayloads(actionID);

  expect({
    erased,
    started: payloads.started.kind,
    settled: payloads.settled?.kind,
  }).toStrictEqual({
    erased: {
      kind: 'failed',
      actionID: expect.any(String),
      reason: expect.stringContaining(
        `garden may not forget the action ${actionID}, which is not its own work`,
      ),
    },
    started: 'present',
    settled: 'present',
  });
});

test('it refuses an ID that names no action in the words it has for an action of other work', async () => {
  const ctx = await setupTest();
  const erased = await ctx.inThread('thread-1').act('garden.erase', { actionID: 'nowhere' });

  expect(erased).toStrictEqual({
    kind: 'failed',
    actionID: expect.any(String),
    reason: expect.stringContaining(
      'garden may not forget the action nowhere, which is not its own work',
    ),
  });
});

test('it takes no thread into account outside an action', async () => {
  const ctx = await setupTest();
  const noted = await ctx.inThread('thread-1').act('garden.note', { text: 'keep the roses' });

  const forgetting = ctx.forgetOutsideAnAction(ctx.pickActionID(noted));

  await expect(forgetting).rejects.toThrow('which is not its own work');
});

test('it forgets the action it checked when the caller changes the subject meanwhile', async () => {
  const ctx = await setupTest();

  const own = await ctx
    .inCause([{ type: 'garden.bed', id: 'bed-1' }])
    .act('garden.note', { text: 'tulips by the gate' });

  const other = await ctx.inThread('thread-2').act('garden.note', { text: 'keep the roses' });

  const otherID = ctx.pickActionID(other);

  const traces = await forgetAndReadTraces(ctx.testHost, {
    words: 'tulips by the gate',
    forget: () => ctx.forgetAndSwap(ctx.pickActionID(own), otherID),
  });

  const payloads = await ctx.readActionPayloads(otherID);

  expect({
    traces,
    started: payloads.started.kind,
    settled: payloads.settled?.kind,
  }).toStrictEqual({
    traces: {
      before: [
        'log: kernel.action-started',
        'log: kernel.action-described',
        'log: kernel.action-settled',
      ],
      after: [],
    },
    started: 'present',
    settled: 'present',
  });
});

test.each(['apply', 'port'] as const)(
  'it refuses the action that forgets, from its %s',
  async (by) => {
    const ctx = await setupTest();

    const erased = await ctx
      .inCause([{ type: 'garden.bed', id: 'bed-1' }])
      .act('garden.erase-itself', { by });

    expect(erased).toStrictEqual({
      kind: 'failed',
      actionID: expect.any(String),
      reason: expect.stringContaining('from inside it'),
    });
  },
);

test('it refuses the action whose send it records', async () => {
  const ctx = await setupTest();

  const posted = await ctx
    .inCause([{ type: 'garden.bed', id: 'bed-1' }])
    .act('garden.post', {}, { waitForOutcomeMs: 5000 });

  const kept = await ctx.readKindPayloads('garden.kept');

  expect({ posted: posted.kind, kept }).toStrictEqual({
    posted: 'done',
    kept: [{ kind: 'present', payload: { text: expect.stringContaining('from inside it') } }],
  });
});

test('it keeps nothing of an action that it forgets while the action prepares', async () => {
  const ctx = await setupTest();

  const pondering = ctx
    .inThread('thread-1')
    .act('garden.ponder', { text: 'tulips by the gate' }, { once: 'call-1' });

  await ctx.preparing.started.promise;

  const listed = await ctx.capability().act('kernel.activity', { state: 'open' });

  invariant(listed.kind === 'done', `the activity read ended ${listed.kind}`);

  const [open] = listed.value.records;

  invariant(open !== undefined, 'the action shows as open while it prepares');

  const traces = await forgetAndReadTraces(ctx.testHost, {
    words: 'tulips by the gate',
    forget: async () => {
      await ctx.inThread('thread-1').act('garden.erase', { actionID: open.id });

      ctx.preparing.gate.resolve(undefined);

      await pondering;
    },
  });

  const pondered = await pondering;

  expect({ kind: pondered.kind, traces }).toStrictEqual({
    kind: 'failed',
    traces: { before: ['log: kernel.action-started'], after: [] },
  });
});
