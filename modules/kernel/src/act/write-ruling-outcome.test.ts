import { expect, test } from 'bun:test';
import { seedStaleProjections } from '@heynixie/events/test-utils';
import invariant from 'tiny-invariant';
import { z } from 'zod';
import { done } from '../authoring/done.ts';
import { defineFeature } from '../feature-kit/define-feature.ts';
import { startTestHost } from '../test-utils/start-test-host.ts';
import type { PolicyInput, Presence } from '../types.ts';

async function setupTest() {
  const kit = defineFeature<Record<string, never>>()({
    name: 'garden',
    subjects: {},
    migrations: [],
  });

  const applied: string[] = [];
  const prepared: string[] = [];

  const open = (name: string) =>
    kit.operation({
      description: 'Opens a gate.',
      input: z.object({ gate: z.string() }),
      output: z.object({ gate: z.string() }),
      impact: () => ({ changesData: true, undoable: false, destinations: [], widensAccess: true }),
      describe: (input) => ({ sentence: `Open ${input.gate}.`, fields: [] }),
      apply: (_tx, input) => {
        applied.push(`${name} ${input.gate}`);

        return Promise.resolve(done(input));
      },
    });

  const garden = kit.feature({
    operations: {
      'garden.unlock': open('unlock'),
      'garden.lend': open('lend'),

      // Its approval claims the question before the prepare.
      'garden.lend-key': kit.operation({
        ...open('lend-key'),
        prepare: () => Promise.resolve(undefined),
      }),

      // Its tap runs out after the prepare ran.
      'garden.weld': kit.operation({
        ...open('weld'),
        prepare: () => {
          prepared.push('weld');

          return Promise.resolve(undefined);
        },
      }),
    },
  });

  const judged: PolicyInput[] = [];

  // Which check of an approval wants the tap, and whether a deny can be lifted by one.
  const wants = { tapAt: 'answer', canRetry: true };

  // A tap that has run out by the time an approval commits.
  const expiring: Presence = { transport: 'push', evidence: { level: 'expiring' } };

  // A tap that has run out by the time an answer is held.
  const passing: Presence = { transport: 'push', evidence: { level: 'passing' } };

  const testHost = await startTestHost({
    features: [garden],
    policy: (_wired, input) => {
      judged.push(input);

      const isAnswer = input.check.kind === 'answer';
      const given = input.check.kind === 'answer' ? input.check.presence : input.presence;

      const isCommit =
        isAnswer && judged.filter((earlier) => earlier.check.kind === 'answer').length % 2 === 0;

      const isAnswerAgain =
        input.operation === 'kernel.answer' &&
        judged.filter((earlier) => earlier.operation === 'kernel.answer').length > 1;

      const isTapped =
        given !== null &&
        !(isCommit && given === expiring) &&
        !(isAnswerAgain && given === passing) &&
        !(input.operation === 'garden.weld' && prepared.length > 0);

      const needsTap =
        input.operation === 'garden.unlock' ||
        input.operation === 'garden.weld' ||
        (wants.tapAt === 'press' &&
          input.operation === 'kernel.answer' &&
          input.answers?.operation === 'garden.lend') ||
        (wants.tapAt === 'answer' && isAnswer);

      if (needsTap && !isTapped) {
        return Promise.resolve({
          kind: 'deny',
          reason: { text: 'it needs a tap', credits: [], detail: { level: 'every-time' } },
          ...(wants.canRetry ? { canRetry: true } : {}),
        });
      }

      const asks = input.operation.startsWith('garden.lend') && input.check.kind === 'new';

      return Promise.resolve({
        kind: asks ? 'ask' : 'allow',
        reason: { text: 'fine', credits: [] },
      });
    },
  });

  const you = testHost.capability(undefined, { transport: 'push' });

  return {
    ...testHost,
    you,
    applied,
    prepared,
    judged,
    wants,
    expiring,
    passing,
    tap: { transport: 'push', evidence: { level: 'every-time' } } satisfies Presence,
    askToLend: async (operation: 'garden.lend' | 'garden.lend-key' = 'garden.lend') => {
      const asked = await you.act(operation, { gate: 'north' });

      invariant(asked.kind === 'asked', `the loan ended ${asked.kind}`);

      const listed = await you.act('kernel.questions', { state: 'open' });

      invariant(listed.kind === 'done', `the questions read ended ${listed.kind}`);

      const [question] = listed.value;

      invariant(question?.description.kind === 'drawn', 'the card has its description');

      return {
        actionID: asked.actionID,
        answer: {
          questionID: question.id,
          choice: 'approve',
          seenDescriptionVersion: question.description.version,
        },
      };
    },
  };
}

test('it lets an action refused for a tap through under the same key once a tap comes with it, and acts once', async () => {
  const ctx = await setupTest();

  const press = (presence?: Presence) =>
    ctx.you.act(
      'garden.unlock',
      { gate: 'north' },
      { once: 'press-1', ...(presence === undefined ? {} : { presence }) },
    );

  const refused = await press();
  const found = await ctx.you.findAction('garden.unlock', 'press-1');
  const opened = await press(ctx.tap);
  const repeated = await press(ctx.tap);

  expect({ refused, found, opened, repeated, applied: ctx.applied }).toStrictEqual({
    refused: {
      kind: 'denied',
      actionID: expect.any(String),
      reason: { text: 'it needs a tap', credits: [], detail: { level: 'every-time' } },
      canRetry: true,
    },
    found: null,
    opened: {
      kind: 'done',
      actionID: expect.any(String),
      value: { gate: 'north' },
      sources: [],
      changed: 'north',
    },
    repeated: opened,
    applied: ['unlock north'],
  });
});

test('it finds a key free after a rebuild from the log when a tap could lift its deny', async () => {
  const ctx = await setupTest();
  const asked = await ctx.askToLend();

  await ctx.you.act('garden.unlock', { gate: 'north' }, { once: 'press-1' });
  await ctx.you.act('kernel.answer', asked.answer, { once: 'press-2' });

  const opened = await ctx.you.act(
    'garden.unlock',
    { gate: 'south' },
    { once: 'press-3', presence: ctx.tap },
  );

  await seedStaleProjections(ctx.store);

  const rebuilt = await ctx.restart();

  const you = rebuilt.capability(undefined, { transport: 'push' });

  const found = await Promise.all([
    you.findAction('garden.unlock', 'press-1'),
    you.findAction('kernel.answer', 'press-2'),
    you.findAction('garden.unlock', 'press-3'),
  ]);

  expect(found).toStrictEqual([null, null, opened]);
});

test.each(['press', 'answer'])(
  'it lets an approval refused for a tap at the check of the %s through under the same key, and runs the action once',
  async (tapAt) => {
    const ctx = await setupTest();

    ctx.wants.tapAt = tapAt;

    const asked = await ctx.askToLend();

    const press = (presence?: Presence) =>
      ctx.you.act('kernel.answer', asked.answer, {
        once: 'press-1',
        ...(presence === undefined ? {} : { presence }),
      });

    await press();

    const found = await ctx.you.findAction('kernel.answer', 'press-1');
    const approved = await press(ctx.tap);
    const repeated = await press(ctx.tap);

    expect({ found, approved, repeated, applied: ctx.applied }).toStrictEqual({
      found: null,
      approved: {
        kind: 'done',
        actionID: expect.any(String),
        value: {
          kind: 'answered',
          result: {
            kind: 'done',
            actionID: asked.actionID,
            value: { gate: 'north' },
            sources: [],
          },
        },
        sources: expect.any(Array),
      },
      repeated: approved,
      applied: ['lend north'],
    });
  },
);

test('it leaves the card open when the tap runs out before the approval commits', async () => {
  const ctx = await setupTest();
  const asked = await ctx.askToLend();

  const refused = await ctx.you.act('kernel.answer', asked.answer, {
    once: 'press-1',
    presence: ctx.expiring,
  });

  const approved = await ctx.you.act('kernel.answer', asked.answer, {
    once: 'press-1',
    presence: ctx.tap,
  });

  expect({ refused, approved, applied: ctx.applied }).toStrictEqual({
    refused: {
      kind: 'done',
      actionID: expect.any(String),
      value: {
        kind: 'not-run',
        result: {
          kind: 'denied',
          actionID: asked.actionID,
          reason: { text: 'it needs a tap', credits: [], detail: { level: 'every-time' } },
          canRetry: true,
        },
      },
      sources: expect.any(Array),
    },
    approved: {
      kind: 'done',
      actionID: expect.any(String),
      value: {
        kind: 'answered',
        result: {
          kind: 'done',
          actionID: asked.actionID,
          value: { gate: 'north' },
          sources: [],
        },
      },
      sources: expect.any(Array),
    },
    applied: ['lend north'],
  });
});

test('it holds no approval whose tap runs out before the hold, and holds it under the same key with a new one', async () => {
  const ctx = await setupTest();
  const asked = await ctx.askToLend();

  ctx.wants.tapAt = 'press';

  await ctx.you.act('kernel.pause', {});

  const refused = await ctx.you.act('kernel.answer', asked.answer, {
    once: 'press-1',
    presence: ctx.passing,
  });

  const held = await ctx.you.act('kernel.answer', asked.answer, {
    once: 'press-1',
    presence: ctx.tap,
  });

  expect({ refused, held, applied: ctx.applied }).toStrictEqual({
    refused: {
      kind: 'denied',
      actionID: expect.any(String),
      reason: { text: 'it needs a tap', credits: [], detail: { level: 'every-time' } },
      canRetry: true,
    },
    held: {
      kind: 'done',
      actionID: expect.any(String),
      value: { kind: 'held', by: expect.any(Array) },
      sources: expect.any(Array),
    },
    applied: [],
  });
});

test('it settles an approval whose tap runs out once the prepare has begun, with nothing to retry', async () => {
  const ctx = await setupTest();
  const asked = await ctx.askToLend('garden.lend-key');
  const refused = await ctx.you.act('kernel.answer', asked.answer, { presence: ctx.expiring });

  expect(refused).toStrictEqual({
    kind: 'done',
    actionID: expect.any(String),
    value: {
      kind: 'answered',
      result: {
        kind: 'denied',
        actionID: asked.actionID,
        reason: { text: 'it needs a tap', credits: [], detail: { level: 'every-time' } },
      },
    },
    sources: expect.any(Array),
  });
});

test('it keeps the key of an action refused with nothing that could lift it', async () => {
  const ctx = await setupTest();

  ctx.wants.canRetry = false;

  const refused = await ctx.you.act('garden.unlock', { gate: 'north' }, { once: 'press-1' });

  const repeated = await ctx.you.act(
    'garden.unlock',
    { gate: 'north' },
    { once: 'press-1', presence: ctx.tap },
  );

  expect([repeated, ctx.applied]).toStrictEqual([refused, []]);
});

test.each(['press', 'answer'])(
  'it leaves an action and an approval refused for a tap at the check of the %s out of activity',
  async (tapAt) => {
    const ctx = await setupTest();

    ctx.wants.tapAt = tapAt;

    const asked = await ctx.askToLend();

    await ctx.you.act('garden.unlock', { gate: 'north' }, { once: 'press-1' });
    await ctx.you.act('kernel.answer', asked.answer, { once: 'press-2' });

    const listed = await ctx.you.act('kernel.activity', {});

    invariant(listed.kind === 'done', `the activity read ended ${listed.kind}`);

    expect(
      listed.value.records
        .filter((record) => record.operation !== 'kernel.questions')
        .map((record) => [record.operation, record.result]),
    ).toStrictEqual([['garden.lend', 'asked']]);
  },
);

test('it tells the policy which operation an approval lets run, and what that does', async () => {
  const ctx = await setupTest();
  const asked = await ctx.askToLend();

  await ctx.you.act('kernel.answer', asked.answer, { presence: ctx.tap });

  const press = ctx.judged.find((input) => input.operation === 'kernel.answer');

  expect(press?.answers).toStrictEqual({ operation: 'garden.lend', effects: ['garden.lend'] });
});

test('it tells the policy the cause of the work that answers', async () => {
  const ctx = await setupTest();
  const asked = await ctx.askToLend();

  const cause = [{ type: 'kernel.action', id: asked.actionID }];
  const page = ctx.capability(['kernel.answer'], { transport: 'push', cause });

  await page.act('kernel.answer', asked.answer, { presence: ctx.tap });

  const checks = ctx.judged.flatMap((input) => (input.check.kind === 'answer' ? input.check : []));

  expect(checks.map((check) => check.cause)).toStrictEqual([cause, cause]);
});

test('it keeps the key of an action refused after its prepare ran, so the prepare never runs twice', async () => {
  const ctx = await setupTest();

  const press = () =>
    ctx.you.act('garden.weld', { gate: 'north' }, { once: 'press-1', presence: ctx.tap });

  const refused = await press();
  const repeated = await press();

  expect({ refused, repeated, prepared: ctx.prepared, applied: ctx.applied }).toStrictEqual({
    refused: {
      kind: 'denied',
      actionID: expect.any(String),
      reason: { text: 'it needs a tap', credits: [], detail: { level: 'every-time' } },
    },
    repeated: refused,
    prepared: ['weld'],
    applied: [],
  });
});
