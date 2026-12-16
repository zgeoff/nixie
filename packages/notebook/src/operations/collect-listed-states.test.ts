import { expect, test } from 'bun:test';
import type { ListedFilter } from './collect-listed-states.ts';
import { collectListedStates } from './collect-listed-states.ts';

test.each<{ role: string; include: 'current' | 'all'; filter: ListedFilter }>([
  {
    role: 'assistant',
    include: 'current',
    filter: { states: ['active'], isPrivateListed: true },
  },
  {
    role: 'assistant',
    include: 'all',
    filter: { states: ['active', 'retired', 'forgotten'], isPrivateListed: true },
  },
  { role: 'owner', include: 'current', filter: { states: ['active'], isPrivateListed: false } },
  {
    role: 'owner',
    include: 'all',
    filter: { states: ['active', 'retired'], isPrivateListed: false },
  },
])('it lists for the $role with include $include', (row) => {
  expect(collectListedStates(row.role, row.include)).toStrictEqual(row.filter);
});
