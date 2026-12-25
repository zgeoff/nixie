import { expect, test } from 'bun:test';
import { parseServiceEvent } from './parse-service-event.ts';

test('it reads an event, and leaves out the fields it has no use for', () => {
  const event = parseServiceEvent('{"type":"response.created","response":{"id":"r1"},"extra":1}');

  expect(event).toStrictEqual({ type: 'response.created', response: { id: 'r1' } });
});

test.each<[string, string | Uint8Array, string]>([
  ['text that is no JSON', 'lanterns by the harbour', 'the service sent text that is not JSON'],
  [
    'JSON that is no event',
    '["lanterns by the harbour"]',
    'the service sent JSON that is not an event',
  ],
  [
    'an event with a field of another kind',
    '{"type":"response.output_audio.delta","delta":["lanterns by the harbour"]}',
    'the service sent an event with an unreadable delta',
  ],
  ['bytes', new Uint8Array([1, 2]), 'the service sent bytes where nixie asked for text'],
])('it refuses %s, and says why without a word of it', (_name, message, reason) => {
  expect(() => parseServiceEvent(message)).toThrowWithMessage(Error, reason);
});
