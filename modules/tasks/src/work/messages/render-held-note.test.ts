import { expect, test } from 'bun:test';
import { renderHeldNote } from './render-held-note.ts';

test('it tells a sender at the wake limit who reads the message, when, and not to send it again', () => {
  const note = renderHeldNote({ to: 'the conversation', times: 20, ownerName: 'your human' });

  expect(note).toBe(
    'Delivered to the conversation. It did not wake them, because this exchange reached 20 messages with no message from your human, timer or outside event. They will read it at their next wake, with any earlier messages. Sending it again adds to the count and does not deliver it sooner.',
  );
});
