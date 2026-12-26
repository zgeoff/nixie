import { expect, test } from 'bun:test';
import { buildMockMessage } from '../test-utils/build-mock-message.ts';
import { buildMockTurn } from '../test-utils/build-mock-turn.ts';
import type { Message } from '../types.ts';
import type { PlaceSentFilesInput } from './place-sent-files.ts';
import { placeSentFiles } from './place-sent-files.ts';

function setupTest() {
  const tools = [{ name: 'garden_send', outcome: 'done', actionID: 'action-1' }] as const;

  return {
    tools,
    question: buildMockMessage({ messageID: 'question', atMs: 1000 }),
    sentFile: buildMockMessage({
      messageID: 'file',
      atMs: 2000,
      author: { kind: 'actor', actorID: 'actor-assistant' },
      text: '',
      files: ['file-1'],
    }),
    buildReply: (messageID: string, atMs: number): Message => ({
      messageID,
      atMs,
      author: { kind: 'sender', sender: 'assistant' },
      state: 'present',
      text: 'The table is ready.',
    }),
    place: (input: Pick<PlaceSentFilesInput, 'messages' | 'turns'>) => {
      const placed = placeSentFiles({ ...input, youID: 'actor-owner' });

      return {
        messages: placed.messages.map((message) => message.messageID),
        filesAfter: [...placed.filesAfter].map(([replyID, files]) => [
          replyID,
          files.map((message) => message.messageID),
        ]),
      };
    },
  };
}

test('it places a sent file under the last reply of its turn', () => {
  const ctx = setupTest();

  const placed = ctx.place({
    messages: [ctx.question, ctx.sentFile, ctx.buildReply('reply', 3000)],
    turns: [
      buildMockTurn({ startedAtMs: 1010, endedAtMs: 3010, replyID: 'reply', tools: ctx.tools }),
    ],
  });

  expect(placed).toStrictEqual({
    messages: ['question', 'reply'],
    filesAfter: [['reply', ['file']]],
  });
});

test('it places a sent file under the final reply of a turn that said more than one', () => {
  const ctx = setupTest();

  const placed = ctx.place({
    messages: [
      ctx.question,
      ctx.sentFile,
      ctx.buildReply('said', 2500),
      ctx.buildReply('reply', 3000),
    ],
    turns: [
      buildMockTurn({ startedAtMs: 1010, endedAtMs: 3010, replyID: 'reply', tools: ctx.tools }),
    ],
  });

  expect(placed).toStrictEqual({
    messages: ['question', 'said', 'reply'],
    filesAfter: [['reply', ['file']]],
  });
});

test('it places a sent file under what the assistant said since, while its turn still runs', () => {
  const ctx = setupTest();

  const placed = ctx.place({
    messages: [ctx.question, ctx.sentFile, ctx.buildReply('said', 2500)],
    turns: [
      buildMockTurn({
        startedAtMs: 1010,
        endedAtMs: null,
        outcome: null,
        replyID: null,
        tools: ctx.tools,
      }),
    ],
  });

  expect(placed.filesAfter).toStrictEqual([['said', ['file']]]);
});

test('it keeps the files of one turn in the order they came', () => {
  const ctx = setupTest();

  const second = buildMockMessage({
    messageID: 'file-2',
    atMs: 2100,
    author: { kind: 'actor', actorID: 'actor-assistant' },
    text: '',
    files: ['file-2'],
  });

  const placed = ctx.place({
    messages: [ctx.question, ctx.sentFile, second, ctx.buildReply('reply', 3000)],
    turns: [
      buildMockTurn({ startedAtMs: 1010, endedAtMs: 3010, replyID: 'reply', tools: ctx.tools }),
    ],
  });

  expect(placed.filesAfter).toStrictEqual([['reply', ['file', 'file-2']]]);
});

test('it leaves a sent file where it came when its turn made no reply, and never takes that of a later turn', () => {
  const ctx = setupTest();

  const placed = ctx.place({
    messages: [ctx.question, ctx.sentFile, ctx.buildReply('later', 6000)],
    turns: [
      buildMockTurn({ startedAtMs: 1010, endedAtMs: 3010, replyID: null, tools: ctx.tools }),
      buildMockTurn({
        turnID: 'turn-2',
        startedAtMs: 5000,
        endedAtMs: 6010,
        replyID: 'later',
      }),
    ],
  });

  expect(placed).toStrictEqual({ messages: ['question', 'file', 'later'], filesAfter: [] });
});

test('it leaves your own files, and a report that another thread sent, where they came', () => {
  const ctx = setupTest();
  const attached = buildMockMessage({ messageID: 'attached', atMs: 1500, files: ['file-3'] });

  const report: Message = {
    messageID: 'report',
    atMs: 2500,
    author: { kind: 'sender', sender: 'garden', threadID: 'garden/bed-1' },
    state: 'present',
    text: 'The bed is dug.',
  };

  const placed = ctx.place({
    messages: [ctx.question, attached, ctx.sentFile, report],
    turns: [
      buildMockTurn({
        startedAtMs: 1010,
        endedAtMs: null,
        outcome: null,
        replyID: null,
        tools: ctx.tools,
      }),
    ],
  });

  expect(placed).toStrictEqual({
    messages: ['question', 'attached', 'file', 'report'],
    filesAfter: [],
  });
});
