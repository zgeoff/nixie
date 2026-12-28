import { expect, test } from 'bun:test';
import { isNarrowerGrant } from './is-narrower-grant.ts';

test.each([
  {
    change: 'a tool is taken away',
    current: { operations: ['a', 'b'], sharedMemory: false },
    next: { operations: ['a'], sharedMemory: false },
    expected: true,
  },
  {
    change: 'one tool is swapped for another',
    current: { operations: ['a'], sharedMemory: false },
    next: { operations: ['b'], sharedMemory: false },
    expected: true,
  },
  {
    change: 'shared memory is turned off',
    current: { operations: ['a'], sharedMemory: true },
    next: { operations: ['a'], sharedMemory: false },
    expected: true,
  },
  {
    change: 'memory is turned off though a tool is added',
    current: { operations: [], sharedMemory: true },
    next: { operations: ['a'], sharedMemory: false },
    expected: true,
  },
  {
    change: 'a tool is added',
    current: { operations: ['a'], sharedMemory: false },
    next: { operations: ['a', 'b'], sharedMemory: false },
    expected: false,
  },
  {
    change: 'shared memory is turned on',
    current: { operations: ['a'], sharedMemory: false },
    next: { operations: ['a'], sharedMemory: true },
    expected: false,
  },
  {
    change: 'the tools are reordered',
    current: { operations: ['a', 'b'], sharedMemory: true },
    next: { operations: ['b', 'a'], sharedMemory: true },
    expected: false,
  },
])('it says whether a grant is narrower when $change', (row) => {
  const isNarrower = isNarrowerGrant(row.current, row.next);

  expect(isNarrower).toBe(row.expected);
});
