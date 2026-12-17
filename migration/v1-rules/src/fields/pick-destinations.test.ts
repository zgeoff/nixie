import { expect, test } from 'bun:test';
import { pickDestinations } from './pick-destinations.ts';

test.each([
  {
    case: "a grant on the task's own places",
    destinations: ['@task'],
    role: 'grant',
    expected: 'none',
  },
  {
    case: 'a grant on another place too',
    destinations: ['@task', 'example.org'],
    role: 'grant',
    expected: null,
  },
  { case: 'a grant on no places', destinations: [], role: 'grant', expected: null },
  {
    case: "a hold on the task's own places",
    destinations: ['@task'],
    role: 'hold',
    expected: null,
  },
] as const)('it picks $expected for $case', (row) => {
  expect(pickDestinations(row.destinations, row.role)).toBe(row.expected);
});
