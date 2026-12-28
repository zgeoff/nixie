import { expect, test } from 'bun:test';
import { formatThreadSubject } from './format-thread-subject.ts';

test('it shows the subject of a thread', () => {
  expect(formatThreadSubject('Ferry fares')).toBe('Ferry fares');
});

test('it gives a neutral name to a thread with no subject, such as one that began with only a file', () => {
  expect(formatThreadSubject('')).toBe('Untitled thread');
});
