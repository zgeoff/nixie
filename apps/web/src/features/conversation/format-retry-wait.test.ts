import { expect, test } from 'bun:test';
import { formatRetryWait } from './format-retry-wait.ts';

test('it says in the words of the wait why no model can answer', () => {
  const text = formatRetryWait({
    waitsFor: { kind: 'model', provider: 'orchard', text: 'The orchard refused its key.' },
  });

  expect(text).toBe(
    'nixie can’t answer yet. The orchard refused its key. nixie goes on by itself once that changes.',
  );
});

test('it does not promise to resume a turn that lost its permission', () => {
  const text = formatRetryWait({
    waitsFor: {
      kind: 'model',
      provider: 'orchard',
      requiresNewTurn: true,
      text: 'Interrupt this turn and start again.',
    },
  });

  expect(text).not.toContain('goes on by itself');
});

test('it says why the turn waits when a rule refuses the place that the model is at', () => {
  const text = formatRetryWait({
    waitsFor: {
      kind: 'place',
      origin: 'https://orchard.test',
      text: 'nixie may not send to https://orchard.test: your rule denies it.',
    },
  });

  expect(text).toBe(
    'nixie can’t answer yet. nixie may not send to https://orchard.test: your rule denies it. nixie goes on by itself once that changes.',
  );
});

test.each([
  { reason: 'overloaded', cause: 'the model provider is overloaded' },
  { reason: 'sandbox', cause: 'the sandbox that reaches the model failed' },
  { reason: 'out_of_memory', cause: 'the sandbox that reaches the model ran out of memory' },
] as const)('it says why the turn waits for $reason and when it tries again', (row) => {
  const text = formatRetryWait({
    reason: row.reason,
    nextAtMs: Date.parse('2027-03-02T09:04:00Z'),
  });

  expect(text.replace(/\d{1,2}:\d{2}\s?(?:AM|PM)?/u, '<time>')).toBe(
    `nixie failed to answer: ${row.cause}. It tries again at <time>, or when you send a message.`,
  );
});
