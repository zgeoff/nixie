import { expect, test } from 'bun:test';
import { buildMockMessage } from './build-mock-message.ts';

test('it builds a present message from the owner', () => {
  expect(buildMockMessage()).toStrictEqual({
    messageID: 'msg-1',
    atMs: 1_800_000_000_000,
    author: { kind: 'actor', actorID: 'actor-owner' },
    state: 'present',
    text: 'Hello',
  });
});

test('it takes the fields a test sets over its defaults', () => {
  expect(buildMockMessage({ messageID: 'msg-2', text: 'Basil?' })).toMatchObject({
    messageID: 'msg-2',
    text: 'Basil?',
  });
});
