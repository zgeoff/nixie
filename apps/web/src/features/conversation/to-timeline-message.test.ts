import { expect, test } from 'bun:test';
import { toTimelineMessage } from './to-timeline-message.ts';

test.each([
  ['your message', { kind: 'actor', actorID: 'actor-you' }, 'present', 'opens-turn'],
  ['your forgotten message', { kind: 'actor', actorID: 'actor-you' }, 'forgotten', 'opens-turn'],
  ['a message of another actor', { kind: 'actor', actorID: 'actor-fern' }, 'present', 'in-turn'],
  ['a reply', { kind: 'sender', sender: 'assistant' }, 'present', 'in-turn'],
  ['a fresh start of yours', { kind: 'actor', actorID: 'actor-you' }, 'fresh-start', 'fresh-start'],
] as const)('it reads %s for its place in the timeline', (_what, author, state, place) => {
  const message = { messageID: 'message-1', atMs: 1000, author, state };

  expect(toTimelineMessage(message, 'actor-you')).toStrictEqual({
    messageID: 'message-1',
    atMs: 1000,
    place,
  });
});
