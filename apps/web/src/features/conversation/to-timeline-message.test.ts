import { expect, test } from 'bun:test';
import { placeTimelineNotes } from '../../system/timeline/place-timeline-notes.ts';
import { toTimelineMessage } from './to-timeline-message.ts';

test.each([
  ['your message', { kind: 'actor', actorID: 'actor-you' }, 'present', 'opens-turn'],
  ['your forgotten message', { kind: 'actor', actorID: 'actor-you' }, 'forgotten', 'opens-turn'],
  ['a message of another actor', { kind: 'actor', actorID: 'actor-fern' }, 'present', 'in-turn'],
  [
    'a message from another thread',
    { kind: 'sender', sender: 'garden', threadID: 'garden/bed-1' },
    'present',
    'incoming',
  ],
  [
    'a notice about another thread',
    { kind: 'sender', sender: 'garden', threadID: 'garden/bed-1', isAbout: true },
    'present',
    'in-turn',
  ],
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

test.each([200, 300])(
  'it places a sent line before a tied response followed by a reply at %i',
  (atMs) => {
    const incoming = toTimelineMessage(
      {
        messageID: 'incoming',
        atMs: 200,
        state: 'present',
        author: { kind: 'sender', sender: 'garden', threadID: 'garden/bed-1' },
      },
      'actor-you',
    );

    const sent = { key: 'sent', atMs: 200 };

    expect(
      placeTimelineNotes(
        [
          { messageID: 'question', atMs: 100, place: 'opens-turn' },
          incoming,
          { messageID: 'later', atMs, place: 'in-turn' },
        ],
        [sent],
      ),
    ).toStrictEqual(new Map([['question', [sent]]]));
  },
);
