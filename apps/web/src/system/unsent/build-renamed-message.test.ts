import { expect, test } from 'bun:test';
import { buildRenamedMessage } from './build-renamed-message.ts';
import type { UnsentMessage } from './types.ts';

test('it gives a message a new ID and session, and forgets its tries and its uploads', () => {
  const message: UnsentMessage = {
    clientActionID: 'press-1',
    operation: 'conversation.post',
    about: null,
    sessionID: 'session-1',
    text: 'What is this?',
    pasted: [],
    zone: 'Australia/Melbourne',
    writtenAtMs: 1000,
    filesID: 'press-1',
    files: [{ name: 'leaf.png', mediaType: 'image/png', uploadedAs: 'file-1' }],
    order: 1,
    isChosen: false,
    failures: 3,
    retryAtMs: 9000,
    refusal: { kind: 'refused', reason: 'nixie is paused.' },
    hasUploadedAgain: false,
  };

  expect(buildRenamedMessage(message, 'session-2', { isChosen: true })).toStrictEqual({
    ...message,
    clientActionID: 'press-1.1',
    sessionID: 'session-2',
    files: [{ name: 'leaf.png', mediaType: 'image/png', uploadedAs: null }],
    isChosen: true,
    failures: 0,
    retryAtMs: null,
    refusal: null,
  });
});
