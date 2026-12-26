import { expect, test } from 'bun:test';
import invariant from 'tiny-invariant';
import { parseUnsentMessage } from './parse-unsent-message.ts';
import { pickNextID } from './pick-next-id.ts';

test.each([
  { clientActionID: 'press-1', expected: 'press-1.1' },
  { clientActionID: 'press-1.1', expected: 'press-1.2' },
])('it picks $expected after $clientActionID', (row) => {
  const message = parseUnsentMessage(
    JSON.stringify({
      clientActionID: row.clientActionID,
      filesID: 'press-1',
      operation: 'conversation.post',
      text: 'Water the ferns.',
      sessionID: 'session-1',
      writtenAtMs: 1_800_000_000_000,
    }),
  );

  invariant(message !== null, 'the message parses');

  expect(pickNextID(message)).toBe(row.expected);
});
