import { expect, test } from 'bun:test';
import { buildUnsentMessage } from './build-unsent-message.ts';

test('it keeps the supplied action ID and time zone', () => {
  const message = buildUnsentMessage(
    { operation: 'conversation.post', about: null, text: 'Map' },
    [],
    {
      sessionID: 'session-1',
      writtenAtMs: 1_800_000_000_000,
      clientActionID: 'press-1',
      zone: 'Pacific/Auckland',
    },
  );

  expect(message).toStrictEqual({
    operation: 'conversation.post',
    about: null,
    text: 'Map',
    clientActionID: 'press-1',
    filesID: 'press-1',
    sessionID: 'session-1',
    zone: 'Pacific/Auckland',
    writtenAtMs: 1_800_000_000_000,
    pasted: [],
    files: [],
    order: 1,
    isChosen: false,
    hasUploadedAgain: false,
    failures: 0,
    retryAtMs: null,
    refusal: null,
  });
});
