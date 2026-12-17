import { expect, test } from 'bun:test';
import { pickCodeRunLimit } from './pick-code-run-limit.ts';

test.each([
  {
    name: 'a stop at the wall time',
    facts: { didStop: true, signal: 'SIGKILL', cutStreams: ['stdout'] },
    expected: 'wall_time',
  },
  {
    name: 'a memory kill counted between the reads',
    facts: { before: { kind: 'count', kills: 0 }, after: { kind: 'count', kills: 1 } },
    expected: 'memory',
  },
  {
    name: 'a SIGKILL with no memory count',
    facts: { signal: 'SIGKILL' },
    expected: 'killed',
  },
  {
    name: 'a cut stderr',
    facts: { cutStreams: ['stderr'] },
    expected: 'output',
  },
  {
    name: 'too many files under out/',
    facts: { filesPassed: { count: 51, bytes: 10 } },
    expected: 'files',
  },
] as const)('it picks $expected for $name', (row) => {
  const hit = pickCodeRunLimit({
    didStop: false,
    signal: null,
    before: { kind: 'unsupported' },
    after: { kind: 'unsupported' },
    cutStreams: [],
    filesPassed: null,
    ...row.facts,
  });

  expect(hit?.kind).toBe(row.expected);
});

test('it picks no limit for a program that exited within every limit', () => {
  const hit = pickCodeRunLimit({
    didStop: false,
    signal: null,
    before: { kind: 'count', kills: 2 },
    after: { kind: 'count', kills: 2 },
    cutStreams: [],
    filesPassed: null,
  });

  expect(hit).toBeNull();
});
