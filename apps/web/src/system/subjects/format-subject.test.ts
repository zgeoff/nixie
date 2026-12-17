import { expect, test } from 'bun:test';
import { formatSubject } from './format-subject.ts';

test('it names a subject by its type and ID', () => {
  expect(formatSubject({ type: 'garden.bed', id: 'bed-1' })).toBe('garden.bed bed-1');
});
