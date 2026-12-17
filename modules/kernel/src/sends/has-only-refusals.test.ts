import { expect, test } from 'bun:test';
import { hasOnlyRefusals } from './has-only-refusals.ts';

test.each([
  { attempts: 0, refused: 0, only: true },
  { attempts: 2, refused: 2, only: true },
  { attempts: 1, refused: 0, only: false },
  { attempts: 3, refused: 2, only: false },
])('it says $only for $attempts attempts with $refused refused', (row) => {
  expect(hasOnlyRefusals({ attempts: row.attempts, refused_count: row.refused })).toBe(row.only);
});
