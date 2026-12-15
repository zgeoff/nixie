import { expect, expectTypeOf, test } from 'bun:test';
import { createSlot } from './create-slot';
import type { Contribution } from './create-slot';

test('it keeps values for two slots of the same type separate and in order', () => {
  const accepted = createSlot<string>();
  const rejected = createSlot<string>();

  const entries = [
    accepted.provide('first'),
    rejected.provide('other'),
    accepted.provide('second'),
  ];

  expect(accepted.collect(entries)).toStrictEqual(['first', 'second']);
});

test('it keeps an array or undefined as a single value', () => {
  const slot = createSlot<readonly number[] | undefined>();

  expect(slot.collect([slot.provide([3, 4]), slot.provide(undefined)])).toStrictEqual([
    [3, 4],
    undefined,
  ]);
});

test('it accepts no public slot and value pair in place of a contribution', () => {
  const slot = createSlot<number>();

  expectTypeOf<{ slot: typeof slot; value: string }>().not.toExtend<Contribution>();
  expectTypeOf<string>().not.toExtend<Parameters<typeof slot.provide>[0]>();
});
