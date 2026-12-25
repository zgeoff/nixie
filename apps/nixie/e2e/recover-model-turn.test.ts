import { expect, test } from 'bun:test';
import type { NixieClient } from '@heynixie/contract';
import { createTempDir } from '@zgeoff/testing/fs';
import invariant from 'tiny-invariant';
import { createFaultNixie } from '../src/test-utils/recover/create-fault-nixie.ts';
import { readAnsweredTurn } from '../src/test-utils/recover/read-answered-turn.ts';
import { startTurnModel } from '../src/test-utils/recover/start-turn-model.ts';
import { waitForKill } from '../src/test-utils/recover/wait-for-kill.ts';

async function setupTest() {
  const folder = createTempDir('recover-turn').path;

  const model = await startTurnModel(
    folder,
    { name: 'notebook_write', input: { title: 'Ferns', body: 'Water on Mondays.' } },
    'The note is written.',
  );

  return {
    model,
    nixie: await createFaultNixie(folder, model.env),
    post: (you: NixieClient) => you.act('conversation.post', { text: 'Note the ferns.' }),

    countNotes: async (you: NixieClient) => {
      const notes = await you.act('notebook.list', {});

      invariant(notes.kind === 'done', `nixie listed no notes: ${JSON.stringify(notes)}`);

      return notes.value.notes.length;
    },

    // The model of these tests has no price, so each request that nixie counts is one more.
    countUnpriced: async (you: NixieClient) => {
      const spending = await you.act('spending.read', {});

      invariant(spending.kind === 'done', `nixie read no spending: ${JSON.stringify(spending)}`);

      return spending.value.models[0]?.unpricedToday;
    },
  };
}

test.each([
  {
    moment: 'inside the action',
    faultPoint: 'before-commit:notebook.note-written',
    requests: { atKill: 1, after: 2 },
  },
  {
    moment: 'after the action and before the loop keeps its result',
    faultPoint: 'after-commit:notebook.note-written',
    requests: { atKill: 1, after: 2 },
  },
  {
    moment: 'before the commit of the last answer',
    faultPoint: 'before-commit:agent.turn-ended',
    requests: { atKill: 2, after: 3 },
  },
  {
    moment: 'after the commit of the last answer',
    faultPoint: 'after-commit:agent.turn-ended',
    requests: { atKill: 2, after: 2 },
  },
])('it answers once and repeats no action after a kill $moment', async (row) => {
  const ctx = await setupTest();

  await using first = await ctx.nixie.start(row.faultPoint);

  const token = await ctx.nixie.enrol(first);

  // the kill can cut the post too, and its own failure names the fault point
  const posting = Promise.allSettled([ctx.post(ctx.nixie.connect(first, token))]);

  await waitForKill(first, row.faultPoint);
  await posting;

  expect(ctx.model.requests).toHaveLength(row.requests.atKill);

  await using second = await ctx.nixie.start(null);

  const you = ctx.nixie.connect(second, token);

  const turn = await readAnsweredTurn(you);
  const notes = await ctx.countNotes(you);

  expect({ ...turn, notes }).toStrictEqual({
    texts: ['Note the ferns.', 'The note is written.'],
    notes: 1,
    toolUses: ['done'],
  });

  expect(ctx.model.requests).toHaveLength(row.requests.after);
});

test('it asks for the last answer again after a kill while the model holds it', async () => {
  const ctx = await setupTest();

  const asked = ctx.model.holdLastAnswer();

  await using first = await ctx.nixie.start(null);

  const token = await ctx.nixie.enrol(first);

  await ctx.post(ctx.nixie.connect(first, token));

  await asked.arrived;

  const exitCode = await first.stop('SIGKILL');

  expect(exitCode).toBe(137);
  expect(ctx.model.requests).toHaveLength(2);

  await using second = await ctx.nixie.start(null);

  const you = ctx.nixie.connect(second, token);

  const turn = await readAnsweredTurn(you);
  const notes = await ctx.countNotes(you);

  expect({ ...turn, notes }).toStrictEqual({
    texts: ['Note the ferns.', 'The note is written.'],
    notes: 1,
    toolUses: ['done'],
  });

  expect(ctx.model.requests).toHaveLength(3);
});

test('it counts a request that a kill cut before its price as one with no known cost', async () => {
  const ctx = await setupTest();

  const asked = ctx.model.holdLastAnswer();

  await using first = await ctx.nixie.start(null);

  const token = await ctx.nixie.enrol(first);

  await ctx.post(ctx.nixie.connect(first, token));

  await asked.arrived;

  const before = await ctx.countUnpriced(ctx.nixie.connect(first, token));

  await first.stop('SIGKILL');

  await using second = await ctx.nixie.start(null);

  const you = ctx.nixie.connect(second, token);

  await readAnsweredTurn(you);

  // the answered request before the kill, the cut one, and the one that asked again
  expect([before, await ctx.countUnpriced(you)]).toStrictEqual([1, 3]);
});
