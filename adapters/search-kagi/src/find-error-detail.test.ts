import { expect, test } from 'bun:test';
import { findErrorDetail } from './find-error-detail.ts';

test.each([
  [{ error: [{ code: '2', message: 'Unauthorized' }] }, 'Unauthorized'],
  [{ error: [{ code: '2' }, { code: '9', message: 'Backend busy' }] }, '2; Backend busy'],
  [{ error: [] }, null],
  ['upstream down', null],
])('it finds in %p the words %p', (body, words) => {
  expect(findErrorDetail(body)).toBe(words);
});
