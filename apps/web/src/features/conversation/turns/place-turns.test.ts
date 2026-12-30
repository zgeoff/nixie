import { expect, test } from 'bun:test';
import { buildMockActionRecord } from '../../../system/test-utils/build-mock-action-record.ts';
import { buildMockMessage } from '../test-utils/build-mock-message.ts';
import { buildMockTranscriptRecord } from '../test-utils/build-mock-transcript-record.ts';
import { buildMockTurn } from '../test-utils/build-mock-turn.ts';
import type { PlaceTurnsInput } from './place-turns.ts';
import { placeTurns } from './place-turns.ts';

function setupTest() {
  return {
    question: buildMockMessage({ messageID: 'question', atMs: 1000 }),
    said: buildMockMessage({
      messageID: 'said',
      atMs: 2000,
      author: { kind: 'actor', actorID: 'actor-assistant' },
    }),
    reply: buildMockMessage({
      messageID: 'reply',
      atMs: 4000,
      author: { kind: 'actor', actorID: 'actor-assistant' },
    }),
    place: (input: Partial<PlaceTurnsInput>) =>
      [
        ...placeTurns({
          messages: [],
          turns: [],
          actions: new Map(),
          records: [],
          showsRecords: false,
          cutTexts: new Map(),
          youID: 'actor-owner',
          ...input,
        }),
      ].map(([messageID, entries]) => [
        messageID,
        entries.map((entry) =>
          entry.kind === 'tools'
            ? {
                tools: entry.tools.map((tool) => tool.name),
                hasTotals: entry.totals !== null,
              }
            : entry.kind,
        ),
      ]),
  };
}

test('it keeps a tool between the two messages the assistant wrote around it', () => {
  const ctx = setupTest();

  const placed = ctx.place({
    messages: [ctx.question, ctx.said, ctx.reply],
    turns: [
      buildMockTurn({
        startedAtMs: 1010,
        endedAtMs: 4010,
        replyID: 'reply',
        tools: [{ name: 'garden_dig', outcome: 'done', actionID: 'action-1' }],
      }),
    ],
    actions: new Map([['action-1', buildMockActionRecord({ id: 'action-1', atMs: 3000 })]]),
  });

  expect(placed).toStrictEqual([['said', [{ tools: ['garden_dig'], hasTotals: true }]]]);
});

test('it folds tools that follow each other, and parts them where a message stands between', () => {
  const ctx = setupTest();

  const placed = ctx.place({
    messages: [ctx.question, ctx.said, ctx.reply],
    turns: [
      buildMockTurn({
        startedAtMs: 1010,
        endedAtMs: 4010,
        replyID: 'reply',
        tools: [
          { name: 'tool_search', outcome: 'done', actionID: null },
          { name: 'garden_dig', outcome: 'done', actionID: 'action-1' },
          { name: 'garden_water', outcome: 'done', actionID: 'action-2' },
          { name: 'garden_rake', outcome: 'invalid', actionID: null },
        ],
      }),
    ],
    actions: new Map([
      ['action-1', buildMockActionRecord({ id: 'action-1', atMs: 1500 })],
      ['action-2', buildMockActionRecord({ id: 'action-2', atMs: 2500 })],
    ]),
  });

  expect(placed).toStrictEqual([
    ['question', [{ tools: ['tool_search', 'garden_dig'], hasTotals: false }]],
    ['said', [{ tools: ['garden_water', 'garden_rake'], hasTotals: true }]],
  ]);
});

test('it puts a tool before the reply of its turn when both have the same time', () => {
  const ctx = setupTest();

  const placed = ctx.place({
    messages: [ctx.question, ctx.reply],
    turns: [
      buildMockTurn({
        startedAtMs: 1010,
        endedAtMs: 4000,
        replyID: 'reply',
        tools: [{ name: 'garden_dig', outcome: 'done', actionID: 'action-1' }],
      }),
    ],
    actions: new Map([['action-1', buildMockActionRecord({ id: 'action-1', atMs: 4000 })]]),
  });

  expect(placed).toStrictEqual([['question', [{ tools: ['garden_dig'], hasTotals: true }]]]);
});

test('it gives a turn that used no tool a line of totals above its reply', () => {
  const ctx = setupTest();

  const placed = ctx.place({
    messages: [ctx.question, ctx.reply],
    turns: [buildMockTurn({ startedAtMs: 1010, endedAtMs: 4010, replyID: 'reply' })],
  });

  expect(placed).toStrictEqual([['question', [{ tools: [], hasTotals: true }]]]);
});

test('it shows the tools of a turn that runs, with no totals yet', () => {
  const ctx = setupTest();

  const placed = ctx.place({
    messages: [ctx.question],
    turns: [
      buildMockTurn({
        startedAtMs: 1010,
        endedAtMs: null,
        outcome: null,
        replyID: null,
        tools: [{ name: 'garden_dig', outcome: null, actionID: null }],
      }),
    ],
  });

  expect(placed).toStrictEqual([['question', [{ tools: ['garden_dig'], hasTotals: false }]]]);
});

test('it ends a turn above the message that cut in, with the words that were cut off', () => {
  const ctx = setupTest();
  const cutIn = buildMockMessage({ messageID: 'cut-in', atMs: 3000 });

  const placed = placeTurns({
    messages: [ctx.question, cutIn],
    turns: [
      buildMockTurn({
        startedAtMs: 1010,
        endedAtMs: 3020,
        outcome: 'interrupted',
        replyID: null,
      }),
    ],
    actions: new Map(),
    records: [],
    showsRecords: false,
    cutTexts: new Map([['turn-1', 'The ferns need']]),
    youID: 'actor-owner',
  });

  expect([...placed.keys()]).toStrictEqual(['question']);

  expect(placed.get('question')?.slice(1)).toStrictEqual([
    { key: 'turn-1/cut', atMs: 3020, kind: 'cut', text: 'The ferns need' },
    { key: 'turn-1/end', atMs: 3020, kind: 'end', text: 'Your message cut in.' },
  ]);
});

test('it says that you interrupted a turn, below a message that waited for its tool', () => {
  const ctx = setupTest();
  const waiting = buildMockMessage({ messageID: 'waiting', atMs: 3000 });

  const placed = placeTurns({
    messages: [ctx.question, waiting],
    turns: [
      buildMockTurn({
        startedAtMs: 1010,
        endedAtMs: 60_000,
        outcome: 'interrupted',
        replyID: null,
      }),
    ],
    actions: new Map(),
    records: [],
    showsRecords: false,
    cutTexts: new Map(),
    youID: 'actor-owner',
  });

  expect(placed.get('waiting')?.slice(1)).toStrictEqual([
    { key: 'turn-1/end', atMs: 60_000, kind: 'end', text: 'You interrupted this turn.' },
  ]);
});

test('it puts a summary where its turn began, and what the assistant had forgotten under the reply', () => {
  const ctx = setupTest();

  const placed = ctx.place({
    messages: [ctx.question, ctx.reply],
    turns: [
      buildMockTurn({
        startedAtMs: 1010,
        endedAtMs: 4010,
        replyID: 'reply',
        compaction: { cause: 'threshold', tokensBefore: 170_000, tokensAfter: 1500 },
        tools: [{ name: 'conversation_forget', outcome: 'done', actionID: 'action-1' }],
      }),
    ],
    actions: new Map([
      [
        'action-1',
        buildMockActionRecord({
          id: 'action-1',
          operation: 'conversation.forget',
          atMs: 3000,
          result: 'done',
        }),
      ],
    ]),
  });

  expect(placed).toStrictEqual([
    ['question', ['summary', { tools: ['conversation_forget'], hasTotals: true }]],
    ['reply', ['forget']],
  ]);
});

test('it says nothing of a forget that you turned down', () => {
  const ctx = setupTest();

  const placed = ctx.place({
    messages: [ctx.question, ctx.reply],
    turns: [
      buildMockTurn({
        startedAtMs: 1010,
        endedAtMs: 4010,
        replyID: 'reply',
        tools: [{ name: 'conversation_forget', outcome: 'asked', actionID: 'action-1' }],
      }),
    ],
    actions: new Map([
      [
        'action-1',
        buildMockActionRecord({
          id: 'action-1',
          operation: 'conversation.forget',
          atMs: 3000,
          result: 'rejected',
        }),
      ],
    ]),
  });

  expect(placed).toStrictEqual([
    ['question', [{ tools: ['conversation_forget'], hasTotals: true }]],
  ]);
});

test('it always marks where the context was built again, and shows the other records only when asked', () => {
  const ctx = setupTest();

  const input = {
    messages: [ctx.question, ctx.reply],
    records: [
      buildMockTranscriptRecord({ eventID: 'event-1', atMs: 1005, kind: 'input' }),
      buildMockTranscriptRecord({
        eventID: 'event-2',
        atMs: 4500,
        kind: 'renewed',
        detail: { reason: 'forget' },
      }),
    ],
  };

  expect([
    ctx.place({ ...input, showsRecords: false }),
    ctx.place({ ...input, showsRecords: true }),
  ]).toStrictEqual([
    [['reply', ['renewal']]],
    [
      ['question', ['record']],
      ['reply', ['renewal', 'record']],
    ],
  ]);
});

test('it keeps what came before every message shown apart, for an earlier page to place', () => {
  const ctx = setupTest();

  const placed = ctx.place({
    messages: [ctx.reply],
    turns: [buildMockTurn({ startedAtMs: 1010, endedAtMs: 4010, replyID: 'reply' })],
  });

  expect(placed).toStrictEqual([[null, [{ tools: [], hasTotals: true }]]]);
});

test('it names the agent whose committed post interrupted a draft in an ordinary thread', () => {
  const ctx = setupTest();

  const peer = {
    ...ctx.reply,
    agentName: 'Juniper',
    messageID: 'peer-post',
  };

  const placed = placeTurns({
    messages: [ctx.question, peer],
    turns: [
      buildMockTurn({
        turnID: 'cut-turn',
        startedAtMs: 1010,
        endedAtMs: 4010,
        outcome: 'interrupted',
      }),
    ],
    actions: new Map(),
    records: [
      buildMockTranscriptRecord({
        kind: 'interrupt',
        turnID: 'cut-turn',
        detail: { post: { type: 'conversation.message', id: 'peer-post' } },
      }),
    ],
    showsRecords: false,
    isOrdinary: true,
    cutTexts: new Map([['cut-turn', 'A partial proposal']]),
    youID: 'actor-owner',
  });

  expect(placed.get('question')?.slice(1)).toStrictEqual([
    {
      key: 'cut-turn/end',
      atMs: 4010,
      kind: 'end',
      text: 'Juniper’s message interrupted this turn.',
    },
  ]);
});
