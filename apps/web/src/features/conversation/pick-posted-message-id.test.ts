import { expect, test } from 'bun:test';
import invariant from 'tiny-invariant';
import { parseUnsentMessage } from '../../system/unsent/parse-unsent-message.ts';
import { pickPostedMessageID } from './pick-posted-message-id.ts';

test.each([
  { name: 'the message nixie made', value: { messageID: 'message-1' }, expected: 'message-1' },
  { name: 'null while nixie has made none', value: undefined, expected: null },
])('it picks $name', (row) => {
  const message = parseUnsentMessage(
    JSON.stringify({
      clientActionID: 'press-1',
      operation: 'conversation.post',
      text: 'Ferns.',
      sessionID: 'session-1',
      writtenAtMs: 1_800_000_000_000,
    }),
  );

  invariant(message !== null, 'the message parses');

  expect(
    pickPostedMessageID({
      message,
      state: 'sent',
      isFromOtherSession: false,
      isStored: true,
      value: row.value,
    }),
  ).toBe(row.expected);
});
