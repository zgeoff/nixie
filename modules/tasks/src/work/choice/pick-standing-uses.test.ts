import { expect, test } from 'bun:test';
import { pickStandingUses } from './pick-standing-uses.ts';

test('it drops the cap on a tool that is gone or that the task no longer gets', () => {
  const tools = [
    { name: 'web_get', operation: 'web.get', broughtBy: null, canRun: true },
    { name: 'garden_dig', operation: 'garden.dig', broughtBy: 'mcp', canRun: true },
  ];

  const uses = pickStandingUses({ 'web.get': 5, 'garden.dig': 1, 'shed.dig': 2 }, tools, ['web']);

  expect(uses).toStrictEqual({ 'web.get': 5 });
});
