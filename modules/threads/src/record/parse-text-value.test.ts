import { expect, test } from 'bun:test';
import { parseTextValue } from './parse-text-value.ts';

test('it keeps no spans of a stored text whose spans overlap, as a delivery keeps none', () => {
  const pasted = Array.from({ length: 600 }, () => ({ start: 0, end: 1, source: 'pasted' }));

  const value = parseTextValue(
    { from_kind: 'user', type: 'threads.text' },
    { kind: 'present', payload: { value: { text: 'x', pasted } } },
  );

  expect(value).toStrictEqual({ text: 'x', pasted: [] });
});

test('it keeps the spans of a stored text that each lie after the one before', () => {
  const pasted = [
    { start: 0, end: 2, source: 'pasted' },
    { start: 3, end: 4, source: 'dropped' },
  ] as const;

  const value = parseTextValue(
    { from_kind: 'user', type: 'threads.text' },
    {
      kind: 'present',
      payload: { value: { text: 'sow it', pasted } },
    },
  );

  expect(value).toStrictEqual({ text: 'sow it', pasted });
});

test('it reads no words from a typed value that holds none', () => {
  const value = parseTextValue(
    { from_kind: 'feature', type: 'letters.arrived' },
    { kind: 'present', payload: { type: 'letters.arrived', value: { sender: 'Ida' } } },
  );

  expect(value).toBeNull();
});
