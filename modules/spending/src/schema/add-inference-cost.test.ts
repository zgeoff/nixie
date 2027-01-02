import { expect, test } from 'bun:test';
import { z } from 'zod';
import { addInferenceCost } from './add-inference-cost.ts';

test.each([
  '{"provider":"orchard","model":"plum","date":"2026-07-03","micros":120}',
  '{"key":"rake","tool":"garden.water","date":"2026-07-03","micros":null}',
])('it preserves the old amount and leaves the account unknown for %s', (input) => {
  const clear = z.record(z.string(), z.json()).parse(JSON.parse(input));

  expect(addInferenceCost.up({ clear, payload: {} })).toStrictEqual({
    clear: { ...clear, inference: null },
    payload: {},
  });
});
