import { expect, test } from 'bun:test';
import { z } from 'zod';
import { ADD_ACTION_WORK } from './add-action-work.ts';
import { parseActionClear } from './parse-action-clear.ts';

test('it migrates an action with its actor and limits without inventing a requester', () => {
  const old = z
    .record(z.string(), z.json())
    .parse(
      JSON.parse(
        '{"operation":"plot.sow","actorID":"keeper","cause":[],"onlyUses":[{"type":"plot.bed","in":["south"]}],"inputDigest":"d","askedAtMs":7}',
      ),
    );

  const next = ADD_ACTION_WORK.up({ clear: old, payload: null });

  expect(parseActionClear('kernel.action-started', next.clear)).toStrictEqual({
    operation: 'plot.sow',
    actorID: 'keeper',
    cause: [],
    onlyUses: [{ type: 'plot.bed', in: ['south'] }],
    inputDigest: 'd',
    askedAtMs: 7,
    work: null,
  });
});

test('it gives an older held answer no implicit caller or audience', () => {
  const object = z.record(z.string(), z.json());

  const old = z
    .object({ clear: object, payload: object })
    .parse(
      JSON.parse(
        '{"clear":{},"payload":{"actor":{"id":"gardener","label":"Gardener"},"presence":null,"cause":[],"answer":{"questionID":"seed","choice":"approve","seenDescriptionVersion":null}}}',
      ),
    );

  expect(ADD_ACTION_WORK.up(old)).toStrictEqual({ clear: { work: null }, payload: old.payload });
});
