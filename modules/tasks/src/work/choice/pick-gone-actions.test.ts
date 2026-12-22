import { expect, test } from 'bun:test';
import { pickGoneActions } from './pick-gone-actions.ts';

test('it picks what no tool answers to, and never a trigger or a tool that only cannot run now', () => {
  const gone = pickGoneActions(
    [
      { name: 'web', source: 'nixie' },
      { name: 'code.run', source: 'nixie' },
      { name: 'garden.dig', source: 'server' },
      { name: 'mail.arrived', source: 'trigger' },
    ],
    [
      { name: 'web_get', operation: 'web.get', broughtBy: null, canRun: true },
      { name: 'code_run', operation: 'code.run', broughtBy: null, canRun: false },
      { name: 'garden_weed', operation: 'garden.weed', broughtBy: 'mcp', canRun: true },
    ],
  );

  expect(gone).toStrictEqual([{ name: 'garden.dig', source: 'server' }]);
});

test('it picks nothing for a task that was given everything', () => {
  expect(pickGoneActions(null, [])).toStrictEqual([]);
});
