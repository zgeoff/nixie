import { expect, test } from 'bun:test';
import { formatHealthRefusal } from './format-health-refusal.ts';

test.each([
  ['degraded', 'nixie reports degraded: models (no model answers), disk (full)'],
  ['unready', 'nixie reports unready: models (no model answers), disk (full)'],
] as const)('it refuses a %s nixie, and names each part that is down', (status, refusal) => {
  const down = [
    { part: 'models', reason: 'no model answers' },
    { part: 'disk', reason: 'full' },
  ];

  expect(formatHealthRefusal(status, down)).toBe(refusal);
});

test('it says so when the log names no part, as while nixie starts', () => {
  expect(formatHealthRefusal('unready', [])).toBe(
    'nixie reports unready, and its log names no part',
  );
});
