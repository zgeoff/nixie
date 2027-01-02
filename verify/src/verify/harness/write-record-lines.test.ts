import { expect, test } from 'bun:test';
import type { FollowedEvent } from './types.ts';
import { writeRecordLines } from './write-record-lines.ts';

function setupTest(events: readonly FollowedEvent[]) {
  const lines: unknown[] = [];
  const seen = { sequence: 0, inboxIDs: new Set<string>() };

  const app = {
    followEvents: async function* followEvents() {
      for (const event of events) {
        yield await Promise.resolve(event);
      }
    },
    readMessageText: (messageID: string) => Promise.resolve(`words of ${messageID}`),
    readThreadID: () => Promise.resolve('fence'),
  };

  return {
    lines,
    seen,
    write: () =>
      writeRecordLines(app, new AbortController().signal, seen, (line) => {
        lines.push(JSON.parse(line));
      }),
  };
}

test('it writes each public message of its thread once, and the turns of every agent in it', async () => {
  const ctx = setupTest([
    {
      sequence: 1,
      kind: 'conversation.membership-opened',
      subject: { type: 'conversation.membership', id: 'member-2' },
      threadID: 'fence',
      inboxID: 'inbox-2',
      note: null,
    },
    {
      sequence: 2,
      kind: 'conversation.message-posted',
      subject: { type: 'conversation.message', id: 'post-1' },
      threadID: 'fence',
      inboxID: null,
      note: null,
    },
    {
      sequence: 3,
      kind: 'threads.delivered',
      subject: { type: 'threads.message', id: 'copy-1' },
      threadID: 'inbox-2',
      inboxID: null,
      note: null,
    },
    {
      sequence: 4,
      kind: 'agent.turn-ended',
      subject: { type: 'agent.turn', id: 'turn-1' },
      threadID: 'inbox-2',
      inboxID: null,
      note: 'replied',
    },
    {
      sequence: 5,
      kind: 'conversation.message-posted',
      subject: { type: 'conversation.message', id: 'post-2' },
      threadID: 'orchard',
      inboxID: null,
      note: null,
    },
  ]);

  await ctx.write();

  expect({ lines: ctx.lines, sequence: ctx.seen.sequence }).toStrictEqual({
    lines: [
      { event: 'record', sequence: 1, kind: 'conversation.membership-opened', text: null },
      {
        event: 'record',
        sequence: 2,
        kind: 'conversation.message-posted',
        text: 'words of post-1',
      },
      { event: 'record', sequence: 4, kind: 'agent.turn-ended', text: 'replied' },
    ],
    sequence: 5,
  });
});
