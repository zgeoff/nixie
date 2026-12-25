import { expect, test } from 'bun:test';
import { collectTranscript } from './collect-transcript.ts';

test('it keeps the last 32,000 characters, oldest line first', () => {
  const transcript = collectTranscript([
    { messageID: 'first', who: 'caller', text: 'far too old' },
    { messageID: 'second', who: 'you', text: `${'a'.repeat(32_000)}end` },
    { messageID: 'third', who: 'caller', text: 'Bye.' },
  ]);

  expect(transcript).toStrictEqual({
    text: expect.stringMatching(/^a+end"\}\n\{"who":"caller","text":"Bye\."\}$/u),
    messageIDs: ['second', 'third'],
  });
});

test('it gives nothing for a call on which nothing was said', () => {
  expect(collectTranscript([])).toStrictEqual({ text: '', messageIDs: [] });
});
