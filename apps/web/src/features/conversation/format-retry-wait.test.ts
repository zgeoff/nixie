import { expect, test } from 'bun:test';
import { formatRetryWait } from './format-retry-wait.ts';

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
