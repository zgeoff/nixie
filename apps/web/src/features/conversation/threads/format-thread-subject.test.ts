import { expect, test } from 'bun:test';
import { formatThreadSubject } from './format-thread-subject.ts';

test('it shows the subject of a thread', () => {
  expect(formatThreadSubject('Ferry fares')).toBe('Ferry fares');
});

test('it names a thread whose subject was forgotten', () => {
  expect(formatThreadSubject('')).toBe('A forgotten thread');
});
