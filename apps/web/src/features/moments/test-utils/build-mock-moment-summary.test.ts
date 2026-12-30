import { expect, test } from 'bun:test';
import { buildMockMomentSummary } from './build-mock-moment-summary.ts';

test('it builds a listed moment, with what you give in place of its own', () => {
  const moment = buildMockMomentSummary({ state: 'retired' });

  expect(moment.state).toBe('retired');
  expect(moment.threadID).toBe('conversation');
});
