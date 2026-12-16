import { expect, test } from 'bun:test';
import type { Hold } from '@heynixie/core';
import type { CardReader } from '../build-nixie-features.ts';
import { presentWatchingStop } from './present-watching-stop.ts';

function setupTest() {
  const forgetHold: Hold = {
    holdID: 'hold-1',
    actor: { actorID: 'actor-assistant', role: 'assistant' },
    operation: 'notebook.forget',
    input: { noteID: 'note-1', version: 2 },
    reason: 'forgets wait for the owner',
    atMs: 1,
    context: {},
  };

  return { present: (owner: CardReader) => presentWatchingStop(owner, forgetHold) };
}

test('it answers stopped when a read for the card finds nixie stopping', async () => {
  const ctx = setupTest();

  const presented = await ctx.present({ call: () => Promise.resolve({ kind: 'stopped' }) });

  expect(presented).toStrictEqual({ kind: 'stopped' });
});

test('it answers the card when its reads are refused for any other reason', async () => {
  const ctx = setupTest();

  const presented = await ctx.present({
    call: () => Promise.resolve({ kind: 'denied', reason: 'a rule denies reading notes' }),
  });

  expect(presented).toStrictEqual({
    kind: 'card',
    card: {
      sentence: "Forget a note you can't read: it is private, or gone",
      fields: [],
      approveLabel: 'Forget note',
      drawnFrom: 'unseen',
    },
  });
});
