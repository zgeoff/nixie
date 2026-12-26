import { expect, test } from 'bun:test';
import { pickServerUses } from './pick-server-uses.ts';

test.each([
  { actions: null, uses: [] },
  { actions: ['web'], uses: [] },
  { actions: ['garden.dig'], uses: [{ type: 'mcp', in: ['garden.dig'] }] },
  { actions: ['web', 'garden'], uses: [{ type: 'mcp', in: ['garden'] }] },
  {
    actions: ['garden.dig', 'shed.open'],
    uses: [{ type: 'mcp', in: ['garden.dig', 'shed.open'] }],
  },
])('it holds a task given $actions to $uses', (row) => {
  const uses = pickServerUses(row.actions, [
    { name: 'web_get', operation: 'web.get', broughtBy: null, canRun: true },
    { name: 'garden_dig', operation: 'garden.dig', broughtBy: 'mcp', canRun: true },
    { name: 'garden_weed', operation: 'garden.weed', broughtBy: 'mcp', canRun: true },
    { name: 'shed_open', operation: 'shed.open', broughtBy: 'mcp', canRun: true },
  ]);

  expect(uses).toStrictEqual(row.uses);
});
