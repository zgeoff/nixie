import { expect, test } from 'bun:test';
import { parseExpectedDifferences } from './parse-expected-differences.ts';

test('it reads the done steps and each entry with its reason and parts', () => {
  const list = {
    doneSteps: ['1a'],
    differences: [
      {
        what: 'v1 opens with status lines',
        why: { kind: 'step' as const, step: '8e' },
        parts: [
          {
            side: 'v1' as const,
            thread: 'conversation',
            part: 'a message',
            digest: 'a1b2c3d4e5f6',
            steps: [1],
          },
        ],
      },
    ],
  };

  expect(parseExpectedDifferences(JSON.stringify(list))).toStrictEqual(list);
});

test.each([
  ['a step that names no step', { kind: 'step', step: 'later' }],
  ['a reason of no known kind', { kind: 'hunch', hunch: 'it looks fine' }],
])('it refuses %s', (_, why) => {
  const list = {
    doneSteps: [],
    differences: [
      {
        what: 'v1 opens with status lines',
        why,
        parts: [
          {
            side: 'v1',
            thread: 'conversation',
            part: 'a message',
            digest: 'a1b2c3d4e5f6',
            steps: [1],
          },
        ],
      },
    ],
  };

  expect(() => parseExpectedDifferences(JSON.stringify(list))).toThrow();
});
