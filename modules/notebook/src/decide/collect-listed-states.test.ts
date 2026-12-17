import { expect, test } from 'bun:test';
import type { ListedFilter } from './collect-listed-states.ts';
import { collectListedStates } from './collect-listed-states.ts';

test.each<{
  actor: string;
  isAssistant: boolean;
  include: 'current' | 'all';
  filter: ListedFilter;
}>([
  {
    actor: 'assistant',
    isAssistant: true,
    include: 'current',
    filter: { states: ['active'], isPrivateListed: true },
  },
  {
    actor: 'assistant',
    isAssistant: true,
    include: 'all',
    filter: { states: ['active', 'retired', 'forgotten'], isPrivateListed: true },
  },
  {
    actor: 'owner',
    isAssistant: false,
    include: 'current',
    filter: { states: ['active'], isPrivateListed: false },
  },
  {
    actor: 'owner',
    isAssistant: false,
    include: 'all',
    filter: { states: ['active', 'retired'], isPrivateListed: false },
  },
])('it lists for the $actor with include $include', (row) => {
  expect(collectListedStates(row.isAssistant, row.include)).toStrictEqual(row.filter);
});
