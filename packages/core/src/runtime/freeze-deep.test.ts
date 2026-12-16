import { expect, test } from 'bun:test';
import { freezeDeep } from './freeze-deep.ts';

test('it freezes nested plain objects and arrays', () => {
  const value = { crop: 'bean', rows: [{ depthCm: 3 }] };

  freezeDeep(value);

  expect([
    Object.isFrozen(value),
    Object.isFrozen(value.rows),
    Object.isFrozen(value.rows[0]),
  ]).toStrictEqual([true, true, true]);
});

test('it leaves an instance of a class unfrozen', () => {
  const sownAt = new Date(0);

  freezeDeep({ sownAt });

  expect(Object.isFrozen(sownAt)).toBe(false);
});
