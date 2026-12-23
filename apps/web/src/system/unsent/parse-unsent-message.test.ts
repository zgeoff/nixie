import { expect, test } from 'bun:test';
import { parseUnsentMessage } from './parse-unsent-message.ts';

test('it reads back a message with its files, its age and why nixie refused it', () => {
  const message = {
    clientActionID: 'press-1',
    operation: 'tasks.message',
    about: { type: 'tasks.task', id: 'task-7' },
    sessionID: 'session-1',
    text: 'Plant the beans first.',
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

test('it reads a copy with only the ID, the operation and the words', () => {
  const text = JSON.stringify({
    clientActionID: 'press-1',
    operation: 'conversation.post',
    text: 'Water the ferns.',
    refusal: { kind: 'lost' },
    files: 'leaf.png',
  });

  expect(parseUnsentMessage(text)).toStrictEqual({
    clientActionID: 'press-1',
    operation: 'conversation.post',
    about: null,
    sessionID: null,
    text: 'Water the ferns.',
    zone: 'UTC',
    writtenAtMs: null,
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

test.each(['', 'not JSON', '[]', '{"text":"Water the ferns."}', '{"clientActionID":"press-1"}'])(
  'it reads no message from %j',
  (text) => {
    expect(parseUnsentMessage(text)).toBeNull();
  },
);
