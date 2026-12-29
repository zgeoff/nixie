import { expect, test } from 'bun:test';
import { parseUnsentMessage } from './parse-unsent-message.ts';

test('it reads back a message with its files, its age and why nixie refused it', () => {
  const message = {
    clientActionID: 'press-1',
    operation: 'conversation.send',
    about: { type: 'conversation.thread', id: 'bed-plan' },
    sessionID: 'session-1',
    fields: { membershipVersion: 2 },
    text: 'Plant the beans first.',
    pasted: [{ start: 10, end: 15, source: 'pasted' }],
    zone: 'Europe/Lisbon',
    writtenAtMs: 1_800_000_000_000,
    filesID: 'press-0',
    files: [{ name: 'leaf.png', mediaType: 'image/png', uploadedAs: 'file-1' }],
    order: 3,
    isChosen: true,
    failures: 2,
    retryAtMs: 1_800_000_004_000,
    refusal: { kind: 'refused', reason: 'quiet hours' },
    hasUploadedAgain: true,
  };

  const parsed: unknown = parseUnsentMessage(JSON.stringify(message));

  expect(parsed).toStrictEqual(message);
});

test('it reads a copy with only the fields every message needs', () => {
  const text = JSON.stringify({
    clientActionID: 'press-1',
    operation: 'conversation.post',
    text: 'Water the ferns.',
    sessionID: 'session-1',
    writtenAtMs: 1_800_000_000_000,
    refusal: { kind: 'lost' },
    files: 'leaf.png',
  });

  expect(parseUnsentMessage(text)).toStrictEqual({
    clientActionID: 'press-1',
    operation: 'conversation.post',
    about: null,
    sessionID: 'session-1',
    text: 'Water the ferns.',
    pasted: [],
    zone: 'UTC',
    writtenAtMs: 1_800_000_000_000,
    filesID: 'press-1',
    files: [],
    order: 0,
    isChosen: false,
    failures: 0,
    retryAtMs: null,
    refusal: null,
    hasUploadedAgain: false,
  });
});

test.each([
  [
    'a span that it cannot read beside one that it can',
    [
      { start: 0, end: 5, source: 'pasted' },
      { start: 6, end: 9, source: 'copied' },
    ],
  ],
  ['a span that starts inside a character', [{ start: 0.5, end: 5, source: 'pasted' }]],
  ['a span that starts before the text', [{ start: -1, end: 5, source: 'pasted' }]],
  ['no list of spans', 'all'],
])('it counts all of the text as typed when a copy holds %s', (_case, pasted) => {
  const text = JSON.stringify({
    clientActionID: 'press-1',
    operation: 'conversation.post',
    text: 'Water the ferns.',
    pasted,
    sessionID: 'session-1',
    writtenAtMs: 1_800_000_000_000,
  });

  expect(parseUnsentMessage(text)?.pasted).toStrictEqual([]);
});

test.each(['', 'not JSON', '[]'])('it reads no message from %j', (text) => {
  expect(parseUnsentMessage(text)).toBeNull();
});

test.each(['clientActionID', 'operation', 'text', 'sessionID', 'writtenAtMs'])(
  'it reads no message from a copy without its %s',
  (field) => {
    const message = {
      clientActionID: 'press-1',
      operation: 'conversation.post',
      text: 'Water the ferns.',
      sessionID: 'session-1',
      writtenAtMs: 1_800_000_000_000,
    };

    expect(parseUnsentMessage(JSON.stringify({ ...message, [field]: undefined }))).toBeNull();
  },
);
