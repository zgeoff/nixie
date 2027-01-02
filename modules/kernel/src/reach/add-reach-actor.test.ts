import { expect, test } from 'bun:test';
import { z } from 'zod';
import { ADD_REACH_ACTOR } from './add-reach-actor.ts';

test('it never attributes an old contact ruling to a particular caller', () => {
  const object = z.record(z.string(), z.json());

  const old = z
    .object({ clear: object, payload: object })
    .parse(
      JSON.parse(
        '{"clear":{"work":"ferry.listen","ruling":"deny","place":"site"},"payload":{"feature":"ferry","origin":"https://tide.example","within":null,"reason":"no crossing"}}',
      ),
    );

  expect(ADD_REACH_ACTOR.up(old)).toStrictEqual({
    clear: old.clear,
    payload: { ...old.payload, actorID: null },
  });

  const gone = { clear: old.clear, payload: null };

  expect(ADD_REACH_ACTOR.up(gone)).toStrictEqual(gone);
});
