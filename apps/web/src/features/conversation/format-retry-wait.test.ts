import { expect, test } from 'bun:test';
import { formatRetryWait } from './format-retry-wait.ts';

test('it says why the turn waits and when it tries again', () => {
  const text = formatRetryWait({
    reason: 'overloaded',
    nextAtMs: Date.parse('2027-03-02T09:04:00Z'),
  });

  expect(text).toMatch(
    /^nixie failed to answer: the model provider is overloaded\. It tries again at \d{1,2}:\d{2}\s?(?:AM|PM)?, or when you send a message\.$/u,
  );
});
