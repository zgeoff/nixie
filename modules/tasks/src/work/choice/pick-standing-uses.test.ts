import { expect, test } from 'bun:test';
import { pickStandingUses } from './pick-standing-uses.ts';

test('it drops the cap on a tool that the task no longer gets', () => {
  const uses = pickStandingUses({ 'web.get': 5, 'garden.dig': 1 }, ['web']);

  expect(uses).toStrictEqual({ 'web.get': 5 });
});

test('it keeps each cap of a task with every tool', () => {
  const uses = pickStandingUses({ 'web.get': 5, 'garden.dig': 1 }, null);

  expect(uses).toStrictEqual({ 'web.get': 5, 'garden.dig': 1 });
});
