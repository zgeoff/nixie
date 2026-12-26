import { expect, test } from 'bun:test';
import { buildMockMomentRead } from './build-mock-moment-read.ts';

test('it builds a moment on one page, with what you give in place of its own', () => {
  const moment = buildMockMomentRead({ title: 'The night the boiler gave out' });

  expect(moment.title).toBe('The night the boiler gave out');
  expect(moment.next).toBeNull();
});
