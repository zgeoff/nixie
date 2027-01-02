import { expect, test } from 'bun:test';
import { act, waitFor, within } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { isRecord } from '@zgeoff/std';
import { buildMockActionRecord } from '../../../system/test-utils/build-mock-action-record.ts';
import { buildMockQuestion } from '../../../system/test-utils/build-mock-question.ts';
import { buildMockWireEvent } from '../../../system/test-utils/build-mock-wire-event.ts';
import { buildStubNixie } from '../../../system/test-utils/build-stub-nixie.ts';
import { buildStubPage } from '../../../system/test-utils/build-stub-page.ts';
import { buildStubTimer } from '../../../system/test-utils/build-stub-timer.ts';
import { buildMockThreadMessage } from '../test-utils/build-mock-thread-message.ts';
import { buildMockThreadRead } from '../test-utils/build-mock-thread-read.ts';
import { buildMockTranscriptRecord } from '../test-utils/build-mock-transcript-record.ts';
import { buildMockTurn } from '../test-utils/build-mock-turn.ts';
import { renderConversation } from '../test-utils/render-conversation.tsx';

function setupTest() {
  const startMs = 1_800_000_000_000;
  const assistant = { kind: 'agent', agentID: 'agent-larch' } as const;

  // A question, words of the assistant, a tool, and the reply.
  const stub = buildStubNixie({
    'conversation.read-thread': buildMockThreadRead({
      messages: [
        buildMockThreadMessage({ messageID: 'msg-1', atMs: startMs, text: 'How are the ferns?' }),
        buildMockThreadMessage({
          messageID: 'msg-2',
          atMs: startMs + 1000,
          author: assistant,
          text: 'Let me look.',
        }),
        buildMockThreadMessage({
          messageID: 'msg-3',
          atMs: startMs + 3000,
          author: assistant,
          text: 'They are dry.',
        }),
      ],
    }),
    'agent.turns': [
      buildMockTurn({
        startedAtMs: startMs + 10,
        endedAtMs: startMs + 3010,
        replyID: 'msg-3',
        tools: [{ name: 'garden_soil', outcome: 'done', actionID: 'action-1' }],
        shownItems: ['seeds:item-1@2'],
      }),
    ],
    'kernel.activity': {
      records: [
        buildMockActionRecord({
          id: 'action-1',
          atMs: startMs + 2000,
          summary: { sentence: 'Test the soil of the ferns', fields: [] },
        }),
      ],
      nextAfterSeq: 1,
      nextBeforeSeq: null,
      hasMore: false,
      isStoppedEarly: false,
    },
    'kernel.result': {
      result: { kind: 'done', actionID: 'action-1', value: 'dry', sources: [] },
      input: { kind: 'present', value: { bed: 'north' } },
    },
    'kernel.actors': [],
    'kernel.questions': [],
    'agent.transcript': [],
  });

  const timer = buildStubTimer();

  return {
    startMs,
    stub: { ...stub, nixie: { ...stub.nixie, startTimer: timer.startTimer } },
    timer,
    user: userEvent.setup(),

    // Answers with one turn, from the time of that earlier message, whose tool ended this way.
    updateEarlierTool: (result: 'asked' | 'done') => {
      stub.updateValue('agent.turns', [
        buildMockTurn({
          startedAtMs: startMs - 4500,
          endedAtMs: startMs - 3000,
          replyID: null,
          tools: [{ name: 'garden_soil', outcome: 'asked', actionID: 'action-1' }],
          shownItems: [],
        }),
      ]);

      stub.updateValue('kernel.activity', {
        records: [
          buildMockActionRecord({
            id: 'action-1',
            atMs: startMs - 4000,
            result,
            summary: { sentence: 'Test the soil of the ferns', fields: [] },
          }),
        ],
        nextAfterSeq: 1,
        nextBeforeSeq: null,
        hasMore: false,
        isStoppedEarly: false,
      });
    },

    // Answers with a full newest page, and with one message before it.
    updatePages: () => {
      stub.updateValueByInput('conversation.read-thread', (input) => {
        const page =
          isRecord(input) && 'beforeMessageID' in input
            ? {
                messages: [
                  buildMockThreadMessage({
                    messageID: 'old-0',
                    atMs: startMs - 5000,
                    text: 'The first word',
                  }),
                ],
              }
            : {
                messages: Array.from({ length: 100 }, (_, index) =>
                  buildMockThreadMessage({ messageID: `new-${index}`, atMs: startMs + index }),
                ),
                next: 'new-0',
              };

        return buildMockThreadRead(page);
      });
    },
    readList: (list: HTMLElement) =>
      [...list.querySelectorAll(':scope > li')].map((item) =>
        (item.querySelector('summary') ?? item).textContent.replace(/Forget$/u, ''),
      ),
  };
}

test('it names only the approvals and sends cancelled by this stop outside the visible turns', async () => {
  const ctx = setupTest();

  ctx.stub.updateValue('agent.turns', []);

  ctx.stub.updateValueByInput('kernel.activity', (input) => ({
    records:
      isRecord(input) && 'query' in input
        ? [
            buildMockActionRecord({
              id: 'stop-1',
              atMs: ctx.startMs + 4000,
              operation: 'conversation.stop',
            }),
          ]
        : [
            buildMockActionRecord({
              operation: 'mail.send',
              sends: [{ sendID: 'send-1', outcome: 'pending', state: 'queued' }],
            }),
          ],
    nextAfterSeq: 2,
    nextBeforeSeq: null,
    hasMore: false,
    isStoppedEarly: false,
  }));

  ctx.stub.updateValueByInput('kernel.questions', (input) =>
    isRecord(input) && input['state'] === 'answered'
      ? ['stop-1', 'stop-2'].map((id) =>
          buildMockQuestion({
            operation: id === 'stop-1' ? 'web.fetch' : 'mail.read',
            state: {
              kind: 'answered',
              byActorID: 'actor-you',
              choice: 'reject',
              atMs: ctx.startMs + 4000,
              presence: null,
              answeredFrom: { type: 'kernel.action', id },
            },
          }),
        )
      : [],
  );

  ctx.stub.updateValue('kernel.result', {
    result: { kind: 'done', actionID: 'stop-1', value: { stopped: ['send-1'] } },
    input: { kind: 'present', value: { threadID: 'conversation', sendIDs: ['send-1'] } },
  });

  const page = renderConversation(ctx.stub);

  const line = await page.rendered.findByText('Stopped. Cancelled mail.send, web.fetch.');

  expect(line).toBeVisible();
});

test('it shows a cancelled approval once when a late answer finds its card closed by the stop', async () => {
  const ctx = setupTest();

  const closedState = {
    kind: 'answered',
    byActorID: 'actor-you',
    choice: 'reject',
    atMs: ctx.startMs + 4000,
    presence: null,
    answeredFrom: { type: 'kernel.action', id: 'stop-1' },
  } as const;

  ctx.stub.updateValue('agent.turns', []);

  ctx.stub.updateValueByInput('kernel.activity', (input) => ({
    records:
      isRecord(input) && 'query' in input
        ? [
            buildMockActionRecord({
              id: 'answer-1',
              operation: 'kernel.answer',
              atMs: ctx.startMs + 5000,
            }),
            buildMockActionRecord({
              id: 'stop-1',
              operation: 'conversation.stop',
              atMs: ctx.startMs + 4000,
            }),
          ]
        : [
            buildMockActionRecord({
              id: 'action-1',
              operation: 'web.fetch',
              cause: [{ type: 'threads.thread', id: 'conversation' }],
            }),
          ],
    nextAfterSeq: 2,
    nextBeforeSeq: null,
    hasMore: false,
    isStoppedEarly: false,
  }));

  ctx.stub.updateValueByInput('kernel.questions', (input) =>
    isRecord(input) && input['state'] === 'answered'
      ? [buildMockQuestion({ operation: 'web.fetch', state: closedState })]
      : [],
  );

  ctx.stub.updateValueByInput('kernel.result', (input) =>
    isRecord(input) && input['actionID'] === 'answer-1'
      ? {
          result: {
            kind: 'done',
            actionID: 'answer-1',
            value: {
              kind: 'closed',
              state: closedState,
              result: {
                kind: 'rejected',
                actionID: 'action-1',
                note: 'The conversation was stopped.',
              },
            },
          },
          input: { kind: 'present', value: { choice: 'approve' } },
        }
      : {
          result: { kind: 'done', actionID: 'stop-1', value: { stopped: [] } },
          input: { kind: 'present', value: { threadID: 'conversation', sendIDs: [] } },
        },
  );

  const page = renderConversation(ctx.stub);

  await page.rendered.findByText('Stopped. Cancelled web.fetch.');

  const lines = page.rendered.getAllByText(/Cancelled/u);

  expect(lines.map((line) => line.textContent)).toStrictEqual(['Stopped. Cancelled web.fetch.']);
});

test('it shows no cancellation for an approval you rejected with the same note as a stop', async () => {
  const ctx = setupTest();

  ctx.stub.updateValue('agent.turns', []);

  ctx.stub.updateValueByInput('kernel.activity', (input) => ({
    records:
      isRecord(input) && 'query' in input
        ? [
            buildMockActionRecord({
              id: 'stop-1',
              operation: 'conversation.stop',
              atMs: ctx.startMs + 5000,
            }),
            buildMockActionRecord({
              id: 'answer-1',
              operation: 'kernel.answer',
              atMs: ctx.startMs + 4000,
            }),
          ]
        : [
            buildMockActionRecord({
              id: 'action-1',
              operation: 'web.fetch',
              cause: [{ type: 'threads.thread', id: 'conversation' }],
            }),
          ],
    nextAfterSeq: 2,
    nextBeforeSeq: null,
    hasMore: false,
    isStoppedEarly: false,
  }));

  ctx.stub.updateValueByInput('kernel.questions', (input) =>
    isRecord(input) && input['state'] === 'answered'
      ? [
          buildMockQuestion({
            operation: 'web.fetch',
            state: {
              kind: 'answered',
              byActorID: 'actor-you',
              choice: 'reject',
              atMs: ctx.startMs + 4000,
              presence: null,
              answeredFrom: null,
            },
          }),
        ]
      : [],
  );

  ctx.stub.updateValueByInput('kernel.result', (input) =>
    isRecord(input) && input['actionID'] === 'answer-1'
      ? {
          result: {
            kind: 'done',
            actionID: 'answer-1',
            value: {
              kind: 'answered',
              result: {
                kind: 'rejected',
                actionID: 'action-1',
                note: 'The conversation was stopped.',
              },
            },
          },
          input: { kind: 'present', value: { choice: 'reject' } },
        }
      : {
          result: { kind: 'done', actionID: 'stop-1', value: { stopped: [] } },
          input: { kind: 'present', value: { threadID: 'conversation', sendIDs: [] } },
        },
  );

  const page = renderConversation(ctx.stub);

  await page.rendered.findByText('Stopped.');

  expect(page.rendered.queryByText(/Cancelled/u)).toBeNull();
});

test('it names the approval that a stop cancelled while the page was open', async () => {
  const ctx = setupTest();
  const page = renderConversation(ctx.stub);

  const reads = () =>
    ctx.stub.calls.filter(
      (call) =>
        call.operation === 'kernel.activity' && isRecord(call.input) && 'query' in call.input,
    ).length;

  await page.rendered.findByText('They are dry.');

  page.open();

  // the opened stream reads the history once more by itself
  await waitFor(() => {
    expect(reads()).toBe(2);
  });

  ctx.stub.updateValueByInput('kernel.activity', (input) => ({
    records:
      isRecord(input) && 'query' in input
        ? [
            buildMockActionRecord({
              id: 'stop-1',
              operation: 'conversation.stop',
              atMs: ctx.startMs + 4000,
            }),
          ]
        : [],
    nextAfterSeq: 1,
    nextBeforeSeq: null,
    hasMore: false,
    isStoppedEarly: false,
  }));

  ctx.stub.updateValue('kernel.result', {
    result: { kind: 'done', actionID: 'stop-1', value: { stopped: [] } },
    input: { kind: 'present', value: { threadID: 'conversation', sendIDs: [] } },
  });

  ctx.stub.updateValueByInput('kernel.questions', (input) =>
    isRecord(input) && input['state'] === 'answered'
      ? [
          buildMockQuestion({
            operation: 'web.fetch',
            state: {
              kind: 'answered',
              byActorID: 'actor-you',
              choice: 'reject',
              atMs: ctx.startMs + 4000,
              presence: null,
              answeredFrom: { type: 'kernel.action', id: 'stop-1' },
            },
          }),
        ]
      : [],
  );

  // one commit records the answer, then the stop
  await act(() => {
    page.tell(
      buildMockWireEvent({
        seq: 2,
        eventKind: 'kernel.question-answered',
        subject: { type: 'kernel.question', id: 'question-1' },
      }),
    );

    page.tell(
      buildMockWireEvent({
        seq: 3,
        eventKind: 'conversation.stopped',
        subject: { type: 'conversation.stop', id: 'stop-event-1' },
      }),
    );

    return Promise.resolve();
  });

  const line = await page.rendered.findByText('Stopped. Cancelled web.fetch.');

  expect(line).toBeVisible();
});

test('it does not read the stop history again when you answer a card', async () => {
  const ctx = setupTest();
  const page = renderConversation(ctx.stub);

  const reads = () =>
    ctx.stub.calls.filter(
      (call) =>
        call.operation === 'kernel.activity' && isRecord(call.input) && 'query' in call.input,
    ).length;

  await page.rendered.findByText('They are dry.');

  page.open();

  await waitFor(() => {
    expect(reads()).toBe(2);
  });

  await act(() => {
    page.tell(buildMockWireEvent({ seq: 2, eventKind: 'kernel.question-answered' }));

    return Promise.resolve();
  });

  await act(() => {
    ctx.timer.advance(1000);

    return Promise.resolve();
  });

  expect(reads()).toBe(2);
});

test('it says which queued send you cancelled, and stops nothing in saying so', async () => {
  const ctx = setupTest();

  ctx.stub.updateValue('agent.turns', []);

  const cancel = buildMockActionRecord({
    id: 'cancel-1',
    atMs: ctx.startMs + 4000,
    operation: 'conversation.stop',
    summary: { sentence: 'Cancel queued sends in the conversation', fields: [] },
  });

  // A search keeps the records whose words hold every word asked for, as nixie's does.
  ctx.stub.updateValueByInput('kernel.activity', (input) => {
    const words = isRecord(input) && typeof input['query'] === 'string' ? input['query'] : null;
    const sentence = cancel.summary?.sentence.toLowerCase() ?? '';
    const found = words?.toLowerCase().split(' ') ?? [];

    return {
      records:
        words === null
          ? [
              buildMockActionRecord({
                operation: 'mail.send',
                sends: [{ sendID: 'send-1', outcome: 'pending', state: 'queued' }],
              }),
            ]
          : [cancel].filter(() => found.every((word) => sentence.includes(word))),
      nextAfterSeq: 2,
      nextBeforeSeq: null,
      hasMore: false,
      isStoppedEarly: false,
    };
  });

  ctx.stub.updateValue('kernel.result', {
    result: { kind: 'done', actionID: 'cancel-1', value: { stopped: ['send-1'] } },
    input: { kind: 'present', value: { threadID: 'conversation', sendIDs: ['send-1'] } },
  });

  const page = renderConversation(ctx.stub);

  const line = await page.rendered.findByText('Cancelled mail.send.');

  expect(line).toBeVisible();
});

test('it offers a retry when the stop history fails to load', async () => {
  const ctx = setupTest();

  ctx.stub.updateValue('agent.turns', []);

  ctx.stub.updateResult('kernel.activity', {
    kind: 'failed',
    actionID: 'read',
    reason: 'unavailable',
  });

  const page = renderConversation(ctx.stub);

  const retry = await page.rendered.findByRole('button', { name: 'Load it again' });

  expect(retry).toBeVisible();
});

test('it shows a tool between the words around it on a page that opens after the turn', async () => {
  const ctx = setupTest();
  const page = renderConversation(ctx.stub);

  await page.rendered.findByText('Test the soil of the ferns · 3.0s');

  expect(ctx.readList(page.rendered.getByRole('list', { name: 'Conversation' }))).toStrictEqual([
    expect.stringContaining('How are the ferns?'),
    expect.stringContaining('Let me look.'),
    'Test the soil of the ferns · 3.0s',
    expect.stringContaining('They are dry.'),
  ]);
});

test('it leaves the inspector open after a slow tap on a phone', async () => {
  const ctx = setupTest();

  const page = renderConversation(ctx.stub, {
    modules: [{ name: 'observer', readModelInspection: () => Promise.resolve(null) }],
  });

  const trigger = await page.rendered.findByRole('button', { name: /How .* answered.*1 tool/u });

  await ctx.user.pointer({ target: trigger, keys: '[TouchA>]' });

  act(() => {
    ctx.timer.advance(500);
  });

  await ctx.user.pointer({ keys: '[/TouchA]' });

  expect(page.rendered.getByRole('dialog')).toBeVisible();
});

test('it peeks at a reply while held and leaves it open on a click', async () => {
  const ctx = setupTest();

  const page = renderConversation(ctx.stub, {
    modules: [{ name: 'observer', readModelInspection: () => Promise.resolve(null) }],
  });

  const trigger = await page.rendered.findByRole('button', { name: /How .* answered.*1 tool/u });

  await ctx.user.pointer({ target: trigger, keys: '[MouseLeft>]' });

  act(() => {
    ctx.timer.advance(500);
  });

  const panel = await page.rendered.findByRole('dialog');

  expect(panel).toBeVisible();

  await ctx.user.pointer({ keys: '[/MouseLeft]' });

  expect(page.rendered.queryByRole('dialog')).toBeNull();

  await ctx.user.click(trigger);

  expect(page.rendered.getByRole('dialog')).toBeVisible();
});

test('it opens the reply’s tools and reads their contents and model request only on demand', async () => {
  const ctx = setupTest();
  const selections: string[] = [];

  const page = renderConversation(ctx.stub, {
    modules: [
      {
        name: 'observer',
        readModelInspection: (_nixie, selection) => {
          const id = selection.kind === 'reply' ? selection.messageID : selection.requestID;

          selections.push(id);

          return Promise.resolve(null);
        },
      },
    ],
  });

  const trigger = await page.rendered.findByRole('button', { name: /How .* answered.*1 tool/u });

  await ctx.user.click(trigger);

  const detail = within(page.rendered.getByRole('dialog', { name: /How .* answered/u }));

  expect(ctx.stub.calls.filter((call) => call.operation === 'kernel.result')).toStrictEqual([]);

  await ctx.user.click(detail.getByRole('button', { name: '1 tool call' }));
  await ctx.user.click(detail.getByRole('button', { name: /Test the soil of the ferns/u }));

  const result = await detail.findByRole('region', { name: 'Result' });

  expect(result).toHaveTextContent('dry');
  expect(selections).toStrictEqual([]);

  await ctx.user.click(detail.getByRole('button', { name: /^Inspect model input/u }));

  const notice = await detail.findByText('Model input unavailable.');

  expect(notice).toBeVisible();
  expect(selections).toStrictEqual(['msg-3']);

  await ctx.user.click(detail.getByRole('button', { name: 'Close reply details' }));

  expect(page.rendered.queryByRole('dialog')).toBeNull();
});

test('it shows a file that a turn sent under the reply, though it came first', async () => {
  const ctx = setupTest();

  ctx.stub.updateValue(
    'conversation.read-thread',
    buildMockThreadRead({
      messages: [
        buildMockThreadMessage({
          messageID: 'msg-1',
          atMs: ctx.startMs,
          text: 'Show me the ferns.',
        }),
        buildMockThreadMessage({
          messageID: 'msg-2',
          atMs: ctx.startMs + 2500,
          author: { kind: 'feature', feature: 'garden' },
          text: '',
          fileIDs: ['file-1'],
        }),
        buildMockThreadMessage({
          messageID: 'msg-3',
          atMs: ctx.startMs + 3000,
          author: { kind: 'agent', agentID: 'agent-larch' },
          text: 'They are dry.',
        }),
      ],
    }),
  );

  const page = renderConversation(ctx.stub, {
    modules: [{ name: 'files', FileView: () => <p>fern.png</p> }],
  });

  await page.rendered.findByText('Test the soil of the ferns · 3.0s');

  expect(ctx.readList(page.rendered.getByRole('list', { name: 'Conversation' }))).toStrictEqual([
    expect.stringContaining('Show me the ferns.'),
    'Test the soil of the ferns · 3.0s',
    expect.stringContaining('They are dry.'),
    expect.stringContaining('fern.png'),
  ]);
});

test.each([
  {
    title: 'with two agents',
    joined: [
      {
        threadID: 'conversation',
        inboxID: 'inbox-rowan',
        agentID: 'agent-rowan',
        membershipID: 'member-rowan',
        model: null,
      },
    ],
    departed: [],
  },
  {
    title: 'that one of two agents left',
    joined: [],
    departed: [
      {
        threadID: 'conversation',
        inboxID: 'inbox-rowan',
        agentID: 'agent-rowan',
        membershipID: 'member-rowan',
        model: null,
      },
    ],
  },
])('it leaves a sent file where it came in a thread $title', async (row) => {
  const ctx = setupTest();
  const read = buildMockThreadRead();

  ctx.stub.updateValue(
    'conversation.read-thread',
    buildMockThreadRead({
      thread: {
        ...read.thread,
        participants: [...read.thread.participants, ...row.joined],
      },
      departedParticipants: [...row.departed],
      messages: [
        buildMockThreadMessage({
          messageID: 'msg-1',
          atMs: ctx.startMs,
          text: 'Show me the ferns.',
        }),
        buildMockThreadMessage({
          messageID: 'msg-2',
          atMs: ctx.startMs + 2500,
          author: { kind: 'feature', feature: 'garden' },
          text: '',
          fileIDs: ['file-1'],
        }),
        buildMockThreadMessage({
          messageID: 'msg-3',
          atMs: ctx.startMs + 3000,
          author: { kind: 'agent', agentID: 'agent-larch' },
          text: 'They are dry.',
        }),
      ],
    }),
  );

  const page = renderConversation(ctx.stub, {
    modules: [{ name: 'files', FileView: () => <p>fern.png</p> }],
  });

  await page.rendered.findAllByText(/^Test the soil of the ferns/u);

  const words = page.rendered.getByRole('list', { name: 'Conversation' }).textContent;

  expect(words.indexOf('fern.png')).toBeLessThan(words.indexOf('They are dry.'));
});

test('it opens a tool in place to what it was given and what came back', async () => {
  const ctx = setupTest();
  const page = renderConversation(ctx.stub);

  const line = await page.rendered.findByText('Test the soil of the ferns · 3.0s');

  await ctx.user.click(line);

  const tool = await page.rendered.findByRole('button', {
    name: 'Test the soil of the ferns → done',
  });

  await ctx.user.click(tool);

  const input = await page.rendered.findByRole('region', { name: 'Input' });

  const result = page.rendered.getByRole('region', { name: 'Result' });

  expect([input.textContent, result.textContent]).toStrictEqual(['Inputbednorth', 'Resultdry']);
});

test('it counts the items a turn was shown, and lets the module that owns them draw them', async () => {
  const ctx = setupTest();

  const page = renderConversation(ctx.stub, {
    modules: [
      {
        name: 'seeds',
        shownItems: {
          namespace: 'seeds',
          formatCount: (count) => `${count} seed packet`,
          View: (props) => (
            <p>{props.items.map((item) => `${item.id} v${item.version}`).join(', ')}</p>
          ),
        },
      },
    ],
  });

  const line = await page.rendered.findByText('Test the soil of the ferns · 1 seed packet · 3.0s');

  await ctx.user.click(line);

  const packets = await page.rendered.findByRole('region', { name: '1 seed packet' });
  const packet = await within(packets).findByText('item-1 v2');

  expect(packet).toBeVisible();
});

test('it keeps the messages when the turns do not load, and loads them on a retry', async () => {
  const ctx = setupTest();

  ctx.stub.updateResult('agent.turns', {
    kind: 'failed',
    actionID: 'a',
    reason: 'the disk is full',
  });

  const page = renderConversation(ctx.stub);

  const alert = await page.rendered.findByText(/^What nixie did in some turns did not load./u);

  expect(page.rendered.getByText('They are dry.')).toBeVisible();

  ctx.stub.updateValue('agent.turns', [
    buildMockTurn({
      startedAtMs: ctx.startMs + 10,
      endedAtMs: ctx.startMs + 3010,
      replyID: 'msg-3',
    }),
  ]);

  await ctx.user.click(within(alert).getByRole('button', { name: 'Load it again' }));

  const line = await page.rendered.findByText('3.0s');

  expect(line).toBeVisible();
});

test.each(['agent.tool-use-ended', 'agent.message', 'agent.context'])(
  'it reads the newest turns again on %s without another module',
  async (eventKind) => {
    const ctx = setupTest();

    ctx.stub.updateValue('agent.turns', []);

    const page = renderConversation(ctx.stub);

    await page.rendered.findByText('They are dry.');

    page.open();

    ctx.stub.updateValue('agent.turns', [
      buildMockTurn({
        startedAtMs: ctx.startMs + 4000,
        endedAtMs: null,
        outcome: null,
        replyID: null,
        tools: [{ name: 'garden_soil', outcome: 'invalid', actionID: null }],
      }),
    ]);

    page.tell(
      buildMockWireEvent({
        eventKind,
        subject: { type: 'agent.thread', id: 'conversation' },
      }),
    );

    await waitFor(() => {
      ctx.timer.advance(1000);

      expect(ctx.stub.calls.filter((call) => call.operation === 'agent.turns')).toHaveLength(3);
    });

    const line = await page.rendered.findByText('garden soil');

    expect(line).toBeVisible();
  },
);

test('it shows transcript records only with the switch on, and keeps the switch on this device', async () => {
  const ctx = setupTest();

  ctx.stub.updateValue('agent.transcript', [
    buildMockTranscriptRecord({
      kind: 'tool-use-input',
      atMs: ctx.startMs + 2000,
      text: '{"bed":1}',
    }),
  ]);

  const page = renderConversation(ctx.stub);

  const choice = await page.rendered.findByLabelText('Transcript records');

  expect(page.rendered.queryByText('Model record: tool use input')).toBeNull();

  await ctx.user.click(choice);

  const record = await page.rendered.findByText('Model record: tool use input');

  expect(record).toBeVisible();
  expect(ctx.stub.nixie.storage.read('nixie.show-transcript')).toBe('on');
});

test('it shows the records that a turn wrote while the switch was off once you turn it on', async () => {
  const ctx = setupTest();
  const page = renderConversation(ctx.stub);

  const choice = await page.rendered.findByLabelText('Transcript records');

  await waitFor(() => {
    expect(ctx.stub.calls.filter((call) => call.operation === 'agent.transcript')).toHaveLength(1);
  });

  await page.rendered.findByText('Let me look.');

  ctx.stub.updateValue('agent.transcript', [
    buildMockTranscriptRecord({ kind: 'request-started', atMs: ctx.startMs + 2000 }),
  ]);

  await ctx.user.click(choice);

  const record = await page.rendered.findByText('Model record: request started');

  expect(record).toBeVisible();
});

test('it reads the turns of each earlier page of messages by that page alone', async () => {
  const ctx = setupTest();

  ctx.updatePages();

  const page = renderConversation(ctx.stub, { linkedMessageID: 'old-0' });

  await page.rendered.findByText('The first word');

  await waitFor(() => {
    expect(
      ctx.stub.calls.filter((call) => call.operation === 'agent.turns').map((call) => call.input),
    ).toIncludeSameMembers([
      { threadID: 'conversation', sinceMs: ctx.startMs },
      { threadID: 'conversation', sinceMs: 0, untilMs: ctx.startMs },
    ]);
  });
});

test.each([
  { type: 'kernel.action', id: 'action-1', both: false },
  { type: 'threads.message', id: 'msg-1', both: false },
  { type: 'agent.thread', id: 'conversation', both: true },
])(
  'it refreshes the affected turn pages after erasing $type and receiving a message',
  async (row) => {
    const ctx = setupTest();

    ctx.updatePages();

    const page = renderConversation(ctx.stub, { linkedMessageID: 'old-0' });

    const reads = () =>
      ctx.stub.calls.filter((call) => call.operation === 'agent.turns').map((call) => call.input);

    await page.rendered.findByText('The first word');

    await waitFor(() => {
      expect(reads()).toHaveLength(2);
    });

    page.open();

    await waitFor(() => {
      expect(reads()).toHaveLength(4);
    });

    page.tell(
      buildMockWireEvent({
        seq: 2,
        eventKind: 'events.erased',
        subject: { type: row.type, id: row.id },
      }),
    );

    page.tell(
      buildMockWireEvent({
        seq: 3,
        eventKind: 'agent.message',
        subject: { type: 'agent.thread', id: 'conversation' },
      }),
    );

    await waitFor(() => {
      ctx.timer.advance(1000);

      expect(reads().slice(4)).toIncludeSameMembers([
        { threadID: 'conversation', sinceMs: ctx.startMs },
        ...(row.both ? [{ threadID: 'conversation', sinceMs: 0, untilMs: ctx.startMs }] : []),
      ]);
    });
  },
);

test('it lets the first read of an earlier page land in a burst of events, then reads it once more', async () => {
  const ctx = setupTest();

  ctx.updatePages();
  ctx.updateEarlierTool('asked');

  const first = ctx.stub.hold('kernel.activity');
  const page = renderConversation(ctx.stub, { linkedMessageID: 'old-0' });

  page.open();

  const countReads = () =>
    ctx.stub.calls.filter(
      (call) =>
        call.operation === 'kernel.activity' && isRecord(call.input) && 'toMs' in call.input,
    ).length;

  await waitFor(() => {
    expect(countReads()).toBe(1);
  });

  for (let events = 0; events < 5; events += 1) {
    page.tell(buildMockWireEvent({ eventKind: 'kernel.answered' }));
    ctx.timer.advance(1000);
  }

  const readsWhileHeld = countReads();

  first.resolve();

  const line = await page.rendered.findByText('Test the soil of the ferns · 1.5s');

  await ctx.user.click(line);

  // the card was answered while the first read was on its way
  ctx.updateEarlierTool('done');
  ctx.timer.advance(1000);

  const answered = await page.rendered.findByText('Test the soil of the ferns → done');

  ctx.timer.advance(5000);

  expect(answered).toBeInTheDocument();
  expect({ readsWhileHeld, reads: countReads() }).toStrictEqual({ readsWhileHeld: 1, reads: 2 });
});

test('it shows that an old card was answered on an earlier page', async () => {
  const ctx = setupTest();

  ctx.updatePages();
  ctx.updateEarlierTool('asked');

  const page = renderConversation(ctx.stub, { linkedMessageID: 'old-0' });

  const line = await page.rendered.findByText('Test the soil of the ferns · 1.5s');

  await ctx.user.click(line);
  await page.rendered.findByText('Test the soil of the ferns → asked');

  page.open();
  ctx.updateEarlierTool('done');
  page.tell(buildMockWireEvent({ eventKind: 'kernel.answered' }));
  ctx.timer.advance(1000);

  const answered = await page.rendered.findByText('Test the soil of the ferns → done');

  expect(answered).toBeInTheDocument();
});

test.each([
  { place: 'an earlier page', linkedMessageID: 'old-0', line: 'Test the soil of the ferns · 1.5s' },
  {
    place: 'the newest page',
    linkedMessageID: undefined,
    line: 'Test the soil of the ferns · 3.0s',
  },
])(
  'it drops the words of the tools on $place at once on a forget, though the new read fails',
  async (row) => {
    const ctx = setupTest();

    if (row.linkedMessageID !== undefined) {
      ctx.updatePages();
      ctx.updateEarlierTool('done');
    }

    const page = renderConversation(ctx.stub, { linkedMessageID: row.linkedMessageID });

    page.open();

    await page.rendered.findByText(row.line);

    const next = ctx.stub.hold('kernel.activity');

    page.tell(
      buildMockWireEvent({
        eventKind: 'events.erased',
        subject: { type: 'kernel.action', id: 'action-1' },
      }),
    );

    await waitFor(() => {
      expect(page.rendered.queryByText(row.line)).toBeNull();
    });

    next.reject(new TypeError('Failed to fetch'));

    await page.rendered.findByText(/^What nixie did in some turns did not load./u);

    expect(page.rendered.queryByText(row.line)).toBeNull();
  },
);

test('it keeps a tool summary while another item is forgotten', async () => {
  const ctx = setupTest();
  const page = renderConversation(ctx.stub);

  const line = await page.rendered.findByText('Test the soil of the ferns · 3.0s');

  ctx.stub.hold('kernel.activity');

  for (const type of ['memory.item', 'kernel.action']) {
    page.tell(buildMockWireEvent({ eventKind: 'events.erased', subject: { type, id: 'other' } }));
  }

  page.tell(
    buildMockWireEvent({
      eventKind: 'events.erased',
      subject: { type: 'threads.message', id: 'msg-1' },
    }),
  );

  await waitFor(() => {
    expect(page.rendered.queryByText('How are the ferns?')).toBeNull();
  });

  expect(line).toBeVisible();
  expect(line).toHaveTextContent('Test the soil of the ferns');
});

test('it keeps no words of the tools once you leave the page', async () => {
  const ctx = setupTest();

  ctx.updatePages();
  ctx.updateEarlierTool('done');

  const page = renderConversation(ctx.stub, { linkedMessageID: 'old-0' });

  await page.rendered.findByText('Test the soil of the ferns · 1.5s');

  const away = page.rendered.getByRole('button', { name: 'Another page' });

  await ctx.user.click(away);

  ctx.stub.hold('kernel.activity');

  await ctx.user.click(away);

  const line = await page.rendered.findByText('garden soil · 1.5s');

  expect(line).toBeVisible();
});

test('it keeps no words of the tools when you leave while their records read again', async () => {
  const ctx = setupTest();
  const page = renderConversation(ctx.stub);

  await page.rendered.findByText('Test the soil of the ferns · 3.0s');

  const countReads = () =>
    ctx.stub.calls.filter((call) => call.operation === 'kernel.activity').length;

  const before = countReads();

  ctx.stub.hold('kernel.activity');
  page.open();

  await waitFor(() => {
    expect(countReads()).toBeGreaterThan(before);
  });

  const away = page.rendered.getByRole('button', { name: 'Another page' });

  await ctx.user.click(away);
  await ctx.user.click(away);

  const line = await page.rendered.findByText('garden soil · 3.0s');

  expect(line).toBeVisible();
});

test('it drops the words of a tool that you forget in the conversation, with no live updates', async () => {
  const ctx = setupTest();

  ctx.stub.updateValue('kernel.forget', {
    erasedEvents: 2,
  });

  const page = renderConversation(ctx.stub);

  const line = await page.rendered.findByText('Test the soil of the ferns · 3.0s');

  await ctx.user.click(line);

  const tool = await page.rendered.findByRole('button', {
    name: 'Test the soil of the ferns → done',
  });

  await ctx.user.click(tool);

  const tools = within(page.rendered.getByRole('list', { name: 'Tools' }));

  const menu = await tools.findByRole('button', { name: 'Tool actions' });

  await ctx.user.click(menu);

  const forget = tools.getByRole('menuitem', { name: 'Forget' });

  await ctx.user.click(forget);

  const confirm = await page.rendered.findByRole('button', { name: 'Forget for good' });

  await waitFor(() => {
    expect(confirm).toBeEnabled();
  });

  ctx.stub.hold('kernel.activity');

  ctx.stub.updateValue('kernel.result', {
    result: {
      kind: 'failed',
      actionID: 'action-1',
      reason: 'the record of this action was forgotten',
    },
    input: { kind: 'forgotten' },
  });

  await ctx.user.click(confirm);

  const bare = await page.rendered.findByText('garden soil · 3.0s');

  // the line stays open where it is, on what the forget left
  const input = await page.rendered.findByRole('region', { name: 'Input' });

  expect(bare).toBeVisible();
  expect(input).toHaveTextContent('This was forgotten.');
});

test('it brings no forgotten words back when the forget comes while the records read again', async () => {
  const ctx = setupTest();
  const page = renderConversation(ctx.stub);

  await page.rendered.findByText('Test the soil of the ferns · 3.0s');

  const countReads = () =>
    ctx.stub.calls.filter((call) => call.operation === 'kernel.activity').length;

  ctx.stub.hold('kernel.activity');

  const before = countReads();

  page.open();

  await waitFor(() => {
    expect(countReads()).toBeGreaterThan(before);
  });

  page.tell(
    buildMockWireEvent({
      eventKind: 'events.erased',
      subject: { type: 'kernel.action', id: 'action-1' },
    }),
  );

  const line = await page.rendered.findByText('garden soil · 3.0s');

  expect(line).toBeVisible();
});

test('it lets the earlier turns finish catching up before reading both pages again', async () => {
  const ctx = setupTest();
  const browser = buildStubPage(false);

  ctx.updatePages();

  const page = renderConversation(
    { ...ctx.stub, nixie: { ...ctx.stub.nixie, page: browser.view } },
    { linkedMessageID: 'old-0' },
  );

  await page.rendered.findByText('The first word');

  const earlier = Promise.withResolvers<[]>();
  const reads = () => ctx.stub.calls.filter((call) => call.operation === 'agent.turns').length;

  await waitFor(() => {
    expect(reads()).toBe(2);
  });

  ctx.stub.updateValueByInput('agent.turns', (input) =>
    isRecord(input) && 'untilMs' in input ? earlier.promise : [],
  );

  await act(() => {
    browser.show();

    return Promise.resolve();
  });

  page.open();

  await waitFor(() => {
    expect(reads()).toBe(4);
  });

  await act(() => {
    page.tell(
      buildMockWireEvent({
        seq: 2,
        eventKind: 'agent.message',
        subject: { type: 'agent.thread', id: 'conversation' },
      }),
    );

    return Promise.resolve();
  });

  await act(() => {
    ctx.timer.advance(1000);

    return Promise.resolve();
  });

  const whileHeld = reads();

  earlier.resolve([]);

  await waitFor(() => {
    ctx.timer.advance(1000);

    expect(reads()).toBe(6);
  });

  expect(whileHeld).toBe(4);
});

test('it reads stop history once for a stop that answers ten approvals', async () => {
  const ctx = setupTest();
  const page = renderConversation(ctx.stub);

  const reads = () =>
    ctx.stub.calls.filter(
      (call) =>
        call.operation === 'kernel.activity' && isRecord(call.input) && 'query' in call.input,
    ).length;

  await page.rendered.findByText('They are dry.');

  page.open();

  await waitFor(() => {
    expect(reads()).toBe(2);
  });

  await act(() => {
    for (let seq = 2; seq < 12; seq += 1) {
      page.tell(buildMockWireEvent({ seq, eventKind: 'kernel.question-answered' }));
    }

    page.tell(buildMockWireEvent({ seq: 12, eventKind: 'conversation.stopped' }));

    return Promise.resolve();
  });

  await act(() => {
    ctx.timer.advance(1000);

    return Promise.resolve();
  });

  expect(reads()).toBe(3);
});
