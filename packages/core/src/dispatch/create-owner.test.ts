import { expect, test } from 'bun:test';
import { z } from 'zod';
import { assemble } from '../assemble.ts';
import { feature } from '../feature.ts';
import { operation } from '../operation.ts';
import type { Answer, Owner, Policy } from '../types.ts';

function setupTest(policy: Policy) {
  const sowings: string[] = [];

  const sow = operation({
    help: 'Sow a tray on a day',
    example: { tray: 'beans', on: new Date('2030-03-01T00:00:00Z') },
    input: z.object({ tray: z.string(), on: z.date() }),
    output: z.string(),
    run: (input) => {
      sowings.push(`${input.tray} ${input.on.toISOString()}`);

      return input.tray;
    },
  });

  const nursery = feature('nursery', 'Sow seed trays', { sow });
  const app = assemble({ policy, features: [nursery] });

  return { app, sowings };
}

test('it approves the held date even after the caller moves its own copy', async () => {
  const ctx = setupTest(() => 'ask');

  const run = await ctx.app
    .forActor({ id: 'grower', role: 'owner' })
    .run(
      async (api) => await api.nursery.sow({ tray: 'beans', on: new Date('2030-03-01T00:00:00Z') }),
    );

  const stepID = run.kind === 'held' ? run.pending.id : 'none';
  const shown = run.kind === 'held' ? run.pending.input : undefined;
  const listed = ctx.app.owner.pending()[0]?.input;

  if (shown instanceof Object && 'on' in shown && shown.on instanceof Date) {
    shown.on.setTime(0);
  }

  if (listed instanceof Object && 'on' in listed && listed.on instanceof Date) {
    listed.on.setTime(0);
  }

  await ctx.app.owner.answer(stepID, 'approve');

  expect(ctx.sowings).toStrictEqual(['beans 2030-03-01T00:00:00.000Z']);
});

test('it keeps the activity record unchanged when a reader edits what it read', async () => {
  const ctx = setupTest(() => 'allow');

  await ctx.app
    .forActor({ id: 'grower', role: 'owner' })
    .run(
      async (api) => await api.nursery.sow({ tray: 'beans', on: new Date('2030-03-01T00:00:00Z') }),
    );

  const [first] = ctx.app.owner.activity();

  if (first !== undefined) {
    first.outcome = 'denied';
  }

  expect(ctx.app.owner.activity().map((entry) => entry.outcome)).toStrictEqual(['done']);
});

test('it runs an approved step once when its handler answers the same step again', async () => {
  const sowings: string[] = [];
  const answers: Promise<Answer>[] = [];
  const held = { stepID: '' };
  const owner: { answer: Owner['answer'] | undefined } = { answer: undefined };

  const sow = operation({
    help: 'Sow a tray',
    example: { tray: 'beans' },
    input: z.object({ tray: z.string() }),
    output: z.string(),
    run: (input) => {
      sowings.push(input.tray);

      if (owner.answer !== undefined) {
        answers.push(owner.answer(held.stepID, 'approve'));
      }

      return input.tray;
    },
  });

  const app = assemble({ policy: () => 'ask', features: [feature('nursery', 'Sow', { sow })] });

  owner.answer = app.owner.answer;

  const run = await app
    .forActor({ id: 'grower', role: 'owner' })
    .run(async (api) => await api.nursery.sow({ tray: 'beans' }));

  held.stepID = run.kind === 'held' ? run.pending.id : 'none';

  const outer = await app.owner.answer(held.stepID, 'approve');
  const inner = await Promise.all(answers);

  expect({ sowings, outer: outer.kind, inner: inner.map((answer) => answer.kind) }).toStrictEqual({
    sowings: ['beans'],
    outer: 'settled',
    inner: ['already-settled'],
  });
});

test('it fails an approval when the policy now asks for a different reason', async () => {
  const reason = { current: 'over budget by 1' };

  const sow = operation({
    help: 'Sow a tray',
    example: { tray: 'beans' },
    input: z.object({ tray: z.string() }),
    output: z.string(),
    run: (input) => input.tray,
  });

  const app = assemble({
    policy: () => ({ decision: 'ask', reason: reason.current }),
    features: [feature('nursery', 'Sow', { sow })],
  });

  const run = await app
    .forActor({ id: 'grower', role: 'owner' })
    .run(async (api) => await api.nursery.sow({ tray: 'beans' }));

  const stepID = run.kind === 'held' ? run.pending.id : 'none';

  reason.current = 'over budget by 40';

  const answer = await app.owner.answer(stepID, 'approve');

  expect(answer).toStrictEqual({
    kind: 'settled',
    receipt: expect.objectContaining({
      outcome: 'failed',
      reason: 'stale: the policy now asks because over budget by 40',
    }),
  });
});
