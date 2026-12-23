import { expect, test } from 'bun:test';
import { UnreadableEventError } from '@heynixie/kernel';
import { parseMessagePayload } from './parse-message-payload.ts';

test('it reads a typed message with every field, and leaves its value to its type', () => {
  const payload = parseMessagePayload(
    { kind: 'threads.delivered', type: 'letters.arrived' },
    {
      type: 'letters.arrived',
      value: { from: 'Ida', text: 7 },
      hasWords: true,
      dueAtMs: 1000,
      isPastLimit: true,
      stale: true,
    },
  );

  expect(payload).toStrictEqual({
    type: 'letters.arrived',
    value: { from: 'Ida', text: 7 },
    hasWords: true,
    dueAtMs: 1000,
    isPastLimit: true,
    isCutShort: false,
  });
});

test('it reads an older delivery of words, whose payload names no type', () => {
  const payload = parseMessagePayload(
    { kind: 'threads.delivered', type: 'threads.text' },
    { value: { text: 'Water the basil', stale: true } },
  );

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
  const payload = parseMessagePayload(
    { kind: 'threads.said', type: 'threads.text' },
    { value: { text: 'It is watered', stale: true }, stale: true },
  );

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
  ['threads.delivered', 'letters.arrived', {}, 'value'],
  ['threads.delivered', 'letters.arrived', { value: null, dueAtMs: 'noon' }, 'dueAtMs'],
  ['threads.delivered', 'letters.arrived', { value: null, isPastLimit: 1 }, 'isPastLimit'],
  ['threads.delivered', 'threads.text', { value: { words: 'Water' } }, 'value.text'],
  ['threads.said', 'threads.text', { value: { text: 7 } }, 'value.text'],
  ['threads.said', 'threads.text', null, 'content'],
] as const)('it refuses %s of %s with %o, and names the field', (kind, type, payload, field) => {
  expect(() => parseMessagePayload({ kind, type }, payload)).toThrowWithMessage(
    UnreadableEventError,
    `${kind} has no usable ${field}`,
  );
});
