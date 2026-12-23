import { expect, test } from 'bun:test';
import { UnreadableEventError } from '@heynixie/kernel';
import { parseMessagePayload } from './parse-message-payload.ts';

test('it reads a typed message with every field, and leaves its value to its type', () => {
  const payload = parseMessagePayload('threads.delivered', {
    type: 'letters.arrived',
    value: { from: 'Ida', text: 7 },
    hasWords: true,
    dueAtMs: 1000,
    isPastLimit: true,
    stale: true,
  });

  expect(payload).toStrictEqual({
    type: 'letters.arrived',
    value: { from: 'Ida', text: 7 },
    hasWords: true,
    dueAtMs: 1000,
    isPastLimit: true,
    isCutShort: false,
  });
});

test('it reads a delivery of words that says nothing else, and drops a field it does not know', () => {
  const payload = parseMessagePayload('threads.delivered', {
    type: 'threads.text',
    value: { text: 'Water the basil', stale: true },
  });

  expect(payload).toStrictEqual({
    type: 'threads.text',
    value: { text: 'Water the basil' },
    hasWords: false,
    dueAtMs: null,
    isPastLimit: false,
    isCutShort: false,
  });
});

test('it reads what a thread said, and drops a field it does not know', () => {
  const payload = parseMessagePayload('threads.said', {
    value: { text: 'It is watered', stale: true },
    stale: true,
  });

  expect(payload).toStrictEqual({
    type: 'threads.text',
    value: { text: 'It is watered' },
    hasWords: false,
    dueAtMs: null,
    isPastLimit: false,
    isCutShort: false,
  });
});

test.each([
  ['threads.delivered', { value: { text: 'Water the basil' } }, 'type'],
  ['threads.delivered', { type: 'letters.arrived' }, 'value'],
  ['threads.delivered', { type: 'letters.arrived', value: null, dueAtMs: 'noon' }, 'dueAtMs'],
  ['threads.delivered', { type: 'letters.arrived', value: null, isPastLimit: 1 }, 'isPastLimit'],
  ['threads.delivered', { type: 'threads.text', value: { words: 'Water' } }, 'value.text'],
  ['threads.said', { value: { text: 7 } }, 'value.text'],
  ['threads.said', null, 'content'],
] as const)('it refuses %s with %o, and names the field', (kind, payload, field) => {
  expect(() => parseMessagePayload(kind, payload)).toThrowWithMessage(
    UnreadableEventError,
    `${kind} has no usable ${field}`,
  );
});
