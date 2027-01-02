import { expect, test } from 'bun:test';
import { ADD_ACTION_WORK } from './add-action-work.ts';
import { parseActionClear } from './parse-action-clear.ts';

test('it migrates an action with its actor and limits without inventing a requester', () => {
  const old = JSON.parse(
    '{"operation":"plot.sow","actorID":"keeper","cause":[],"onlyUses":[{"type":"plot.bed","in":["south"]}],"inputDigest":"d","askedAtMs":7}',
  );

  const next = ADD_ACTION_WORK.up({ clear: old, payload: null });

  expect(parseActionClear('kernel.action-started', next.clear)).toStrictEqual({
    ...old,
    work: null,
  });
});

test('it gives an older held answer no implicit caller or audience', () => {
  const old = JSON.parse(
    '{"clear":{},"payload":{"actor":{"id":"gardener","label":"Gardener"},"presence":null,"cause":[],"answer":{"questionID":"seed","choice":"approve","seenDescriptionVersion":null}}}',
  );

  expect(ADD_ACTION_WORK.up(old)).toStrictEqual({ clear: { work: null }, payload: old.payload });
});
