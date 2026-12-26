import { expect, test } from 'bun:test';
import invariant from 'tiny-invariant';
import { z } from 'zod';
import { done } from '../../authoring/done.ts';
import { defineFeature } from '../../feature-kit/define-feature.ts';
import { startTestHost } from '../../test-utils/start-test-host.ts';
import type { PolicyInput, Ruling } from '../../types.ts';
import { BEGUN_APPROVAL_REASON } from './run-answer-sweep.ts';

async function setupTest() {
  const preparing = Promise.withResolvers<undefined>();
  const gate: { blocks: boolean } = { blocks: true };
  const pruned: string[] = [];
  const prepares: string[] = [];
  const judged: PolicyInput[] = [];

  // Each call defines the feature again, as a new process does. While the gate blocks, prepare holds
  // until the host stops, so a stop or a crash cuts the answer short.
  const buildOrchard = () => {
    const kit = defineFeature<Record<string, never>>()({
      name: 'orchard',
      subjects: { tree: { shortIDPrefix: 'tre', forget: 'plain' } },
      migrations: [],
    });

    const prune = kit.operation({
      description: 'Prunes a tree.',
      input: z.object({ name: z.string().min(1) }),
      output: z.object({ pruned: z.string() }),
      impact: () => ({ changesData: true, undoable: true, destinations: [], widensAccess: false }),
      describe: (input) => ({ sentence: `Prune ${input.name}.`, fields: [] }),
      prepare: async (input, context) => {
        prepares.push(input.name);
        preparing.resolve(undefined);

        if (gate.blocks) {
          const stopped = Promise.withResolvers<undefined>();

          context.signal.addEventListener(
            'abort',
            () => {
              stopped.resolve(undefined);
            },
            { once: true },
          );

          await stopped.promise;
        }
      },
      apply: (_tx, input) => {
        pruned.push(input.name);

        return Promise.resolve(done({ pruned: input.name }));
      },
    });

    return kit.feature({ operations: { 'orchard.prune': prune }, projections: [] });
  };

  const policy = (_wired: unknown, input: PolicyInput): Promise<Ruling> => {
    judged.push(input);

    const asks = input.operation === 'orchard.prune' && input.check.kind === 'new';

    return Promise.resolve({
      kind: asks ? 'ask' : 'allow',
      reason: { text: `ruled on ${input.operation}`, credits: [] },
    });
  };

  const host = await startTestHost({ features: [buildOrchard()], policy, startMs: 4_000_000 });

  const capability = host.capability();

  return {
    host,
    buildOrchard,
    gate,
    pruned,
    prepares,
    preparing: preparing.promise,
    capability,
    askToPrune: async () => {
      const asked = await capability.act(
        'orchard.prune',
        { name: 'apple' },
        { once: 'thread-1/call-1' },
      );

      invariant(asked.kind === 'asked', `the policy asks before pruning, got ${asked.kind}`);

      const questions = await capability.act('kernel.questions', { state: 'open' });

      invariant(questions.kind === 'done', 'the questions read');

      const [question] = questions.value;

      invariant(question?.description.kind === 'drawn', 'the question has a description');

      return {
        actionID: asked.actionID,
        answer: {
          questionID: asked.questionID,
          choice: 'approve',
          seenDescriptionVersion: question.description.version,
        },
      };
    },
  };
}

test('#runAnswerSweep settles an answer a stopped host left running as failed, at the next start', async () => {
  const ctx = await setupTest();
  const asked = await ctx.askToPrune();

  void Promise.allSettled([ctx.capability.act('kernel.answer', asked.answer)]);

  await ctx.preparing;

  const restarted = await ctx.host.restart([ctx.buildOrchard()]);
  const activity = await restarted.capability().act('kernel.activity', {});

  const answers =
    activity.kind === 'done'
      ? activity.value.records
          .filter((record) => record.operation === 'kernel.answer')
          .map((record) => record.result)
      : null;

  expect(answers).toStrictEqual(['failed']);
});

test.each(['restart', 'crash'] as const)(
  '#runAnswerSweep settles a held action whose approval a %s cut short in prepare as failed, as one that may have run, and tells its caller',
  async (end) => {
    const ctx = await setupTest();
    const asked = await ctx.askToPrune();

    void Promise.allSettled([ctx.capability.act('kernel.answer', asked.answer)]);

    await ctx.preparing;

    const restarted = await ctx.host[end]([ctx.buildOrchard()]);
    const questions = await restarted.capability().act('kernel.questions', {});
    const activity = await restarted.capability().act('kernel.activity', {});

    const states =
      questions.kind === 'done' ? questions.value.map((question) => question.state) : null;

    const prunes =
      activity.kind === 'done'
        ? activity.value.records
            .filter((record) => record.operation === 'orchard.prune')
            .map((record) => record.result)
        : null;

    await restarted.runWorker('kernel.due');

    const told = restarted.notices.map((notice) => ({
      actionID: notice.actionID,
      once: notice.once,
      result: notice.result,
    }));

    expect({ states, prunes, told }).toStrictEqual({
      states: [
        {
          kind: 'answered',
          byActorID: 'owner',
          choice: 'approve',
          atMs: 4_000_000,
          presence: null,
          answeredFrom: null,
        },
      ],
      prunes: ['failed'],
      told: [
        {
          actionID: asked.actionID,
          once: 'thread-1/call-1',
          result: { kind: 'failed', actionID: asked.actionID, reason: BEGUN_APPROVAL_REASON },
        },
      ],
    });
  },
);

test.each(['restart', 'crash'] as const)(
  '#runAnswerSweep leaves a held action whose approval a %s cut short in prepare closed to a later answer, which prepares nothing',
  async (end) => {
    const ctx = await setupTest();
    const asked = await ctx.askToPrune();

    void Promise.allSettled([ctx.capability.act('kernel.answer', asked.answer)]);

    await ctx.preparing;

    ctx.gate.blocks = false;

    const restarted = await ctx.host[end]([ctx.buildOrchard()]);
    const again = await restarted.capability().act('kernel.answer', asked.answer);

    const value = again.kind === 'done' ? again.value : null;

    expect({ value, prepares: ctx.prepares, pruned: ctx.pruned }).toStrictEqual({
      value: {
        kind: 'closed',
        state: expect.objectContaining({ kind: 'answered', choice: 'approve' }),
        result: { kind: 'failed', actionID: expect.any(String), reason: BEGUN_APPROVAL_REASON },
      },
      prepares: ['apple'],
      pruned: [],
    });
  },
);

test('#runAnswerSweep leaves an approved action that finished before a crash done, and a repeat under its key gives its result and asks nothing new', async () => {
  const ctx = await setupTest();
  const asked = await ctx.askToPrune();

  ctx.gate.blocks = false;

  await ctx.capability.act('kernel.answer', asked.answer);

  const restarted = await ctx.host.crash([ctx.buildOrchard()]);

  const you = restarted.capability();

  const repeat = await you.act('orchard.prune', { name: 'apple' }, { once: 'thread-1/call-1' });
  const questions = await you.act('kernel.questions', {});

  const states =
    questions.kind === 'done' ? questions.value.map((question) => question.state.kind) : null;

  expect({ repeat, states, prepares: ctx.prepares, pruned: ctx.pruned }).toStrictEqual({
    repeat: {
      kind: 'done',
      actionID: asked.actionID,
      value: { pruned: 'apple' },
      sources: [],
      changed: 'apple',
    },
    states: ['answered'],
    prepares: ['apple'],
    pruned: ['apple'],
  });
});

test('#runAnswerSweep gives a repeat under the key of an approved action that a crash cut short in prepare the reason it failed, and prepares nothing again', async () => {
  const ctx = await setupTest();
  const asked = await ctx.askToPrune();

  void ctx.capability.act('kernel.answer', asked.answer);

  await ctx.preparing;

  ctx.gate.blocks = false;

  const restarted = await ctx.host.crash([ctx.buildOrchard()]);

  const repeat = await restarted
    .capability()
    .act('orchard.prune', { name: 'apple' }, { once: 'thread-1/call-1' });

  expect({ repeat, prepares: ctx.prepares, pruned: ctx.pruned }).toStrictEqual({
    repeat: { kind: 'failed', actionID: asked.actionID, reason: BEGUN_APPROVAL_REASON },
    prepares: ['apple'],
    pruned: [],
  });
});
