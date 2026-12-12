import { expect, test } from 'bun:test';
import { planTaskMessage } from './plan-task-message';

test('it sends a question one hop past its step, wakes a receiver that wakes for messages, and opens a wait', () => {
  expect(
    planTaskMessage(
      {
        from: 'planner',
        to: 'conversation',
        kind: 'question',
        body: 'Which day suits the dentist?',
        replyTo: null,
        wake: true,
      },
      {
        senderHop: 2,
        receiverState: 'waiting',
        isReplyToKnown: false,
        isAnswerToOpenWait: false,
      },
      {
        directory: [
          {
            taskID: 'conversation',
            name: 'Conversation',
            brief: 'Talks.',
            wakeable: true,
            speaker: 'conversation',
          },
        ],
        hopLimit: 20,
      },
    ),
  ).toStrictEqual({
    status: 'send',
    hop: 3,
    woke: true,
    hold: 'none',
    opensWait: true,
  });
});

test('it holds a message one hop past the limit, and wakes nobody', () => {
  expect(
    planTaskMessage(
      {
        from: 'planner',
        to: 'conversation',
        kind: 'chat',
        body: 'Still there?',
        replyTo: null,
        wake: true,
      },
      {
        senderHop: 3,
        receiverState: 'waiting',
        isReplyToKnown: false,
        isAnswerToOpenWait: false,
      },
      {
        directory: [
          {
            taskID: 'conversation',
            name: 'Conversation',
            brief: 'Talks.',
            wakeable: true,
            speaker: 'conversation',
          },
        ],
        hopLimit: 3,
      },
    ),
  ).toStrictEqual({
    status: 'send',
    hop: 4,
    woke: false,
    hold: 'hop_limit',
    opensWait: false,
  });
});

test('it sends a message that reaches the limit exactly, and wakes the receiver', () => {
  expect(
    planTaskMessage(
      {
        from: 'planner',
        to: 'conversation',
        kind: 'chat',
        body: 'Still there?',
        replyTo: null,
        wake: true,
      },
      {
        senderHop: 2,
        receiverState: 'waiting',
        isReplyToKnown: false,
        isAnswerToOpenWait: false,
      },
      {
        directory: [
          {
            taskID: 'conversation',
            name: 'Conversation',
            brief: 'Talks.',
            wakeable: true,
            speaker: 'conversation',
          },
        ],
        hopLimit: 3,
      },
    ),
  ).toStrictEqual({
    status: 'send',
    hop: 3,
    woke: true,
    hold: 'none',
    opensWait: false,
  });
});

test.each([
  { kind: 'question', receiverState: 'waiting', hold: 'next_run', woke: false, opensWait: false },
  { kind: 'request', receiverState: 'waiting', hold: 'next_run', woke: false, opensWait: false },
  { kind: 'question', receiverState: 'running', hold: 'none', woke: true, opensWait: true },
  { kind: 'request', receiverState: 'running', hold: 'none', woke: true, opensWait: true },
  { kind: 'progress', receiverState: 'running', hold: 'none', woke: true, opensWait: false },
] as const)(
  'it plans a $kind to an asleep receiver in the $receiverState state as hold $hold',
  (row) => {
    expect(
      planTaskMessage(
        {
          from: 'conversation',
          to: 'sweeper',
          kind: row.kind,
          body: 'Skip the note about the bike.',
          replyTo: null,
          wake: true,
        },
        {
          senderHop: 0,
          receiverState: row.receiverState,
          isReplyToKnown: false,
          isAnswerToOpenWait: false,
        },
        {
          directory: [
            {
              taskID: 'sweeper',
              name: 'Sweeper',
              brief: 'Saves.',
              wakeable: false,
              speaker: 'plain_task',
            },
          ],
          hopLimit: 20,
        },
      ),
    ).toStrictEqual({
      status: 'send',
      hop: 1,
      woke: row.woke,
      hold: row.hold,
      opensWait: row.opensWait,
    });
  },
);

test('it holds a message to a running asleep receiver past the hop limit', () => {
  expect(
    planTaskMessage(
      {
        from: 'conversation',
        to: 'sweeper',
        kind: 'question',
        body: 'Skip the note about the bike.',
        replyTo: null,
        wake: true,
      },
      {
        senderHop: 3,
        receiverState: 'running',
        isReplyToKnown: false,
        isAnswerToOpenWait: false,
      },
      {
        directory: [
          {
            taskID: 'sweeper',
            name: 'Sweeper',
            brief: 'Saves.',
            wakeable: false,
            speaker: 'plain_task',
          },
        ],
        hopLimit: 3,
      },
    ),
  ).toStrictEqual({
    status: 'send',
    hop: 4,
    woke: false,
    hold: 'hop_limit',
    opensWait: true,
  });
});

test('it sends a message with no wake as no hold, and wakes nobody', () => {
  expect(
    planTaskMessage(
      {
        from: 'planner',
        to: 'conversation',
        kind: 'progress',
        body: 'Halfway.',
        replyTo: null,
        wake: false,
      },
      {
        senderHop: 0,
        receiverState: 'waiting',
        isReplyToKnown: false,
        isAnswerToOpenWait: false,
      },
      {
        directory: [
          {
            taskID: 'conversation',
            name: 'Conversation',
            brief: 'Talks.',
            wakeable: true,
            speaker: 'conversation',
          },
        ],
        hopLimit: 20,
      },
    ),
  ).toStrictEqual({
    status: 'send',
    hop: 1,
    woke: false,
    hold: 'none',
    opensWait: false,
  });
});

test('it opens no wait for a question to a scheduled receiver sent with no wake', () => {
  expect(
    planTaskMessage(
      {
        from: 'conversation',
        to: 'sweeper',
        kind: 'question',
        body: 'Did you save the note about the bike?',
        replyTo: null,
        wake: false,
      },
      {
        senderHop: 0,
        receiverState: 'waiting',
        isReplyToKnown: false,
        isAnswerToOpenWait: false,
      },
      {
        directory: [
          {
            taskID: 'sweeper',
            name: 'Sweeper',
            brief: 'Saves.',
            wakeable: false,
            speaker: 'plain_task',
          },
        ],
        hopLimit: 20,
      },
    ),
  ).toStrictEqual({
    status: 'send',
    hop: 1,
    woke: false,
    hold: 'none',
    opensWait: false,
  });
});

test.each([
  {
    label: 'an empty body',
    body: '  ',
    to: 'conversation',
    receiverState: 'waiting',
    replyTo: null,
    refusal: { reason: 'empty_body' },
  },
  {
    label: 'a message to itself',
    body: 'Hi.',
    to: 'planner',
    receiverState: 'running',
    replyTo: null,
    refusal: { reason: 'self' },
  },
  {
    label: 'a task outside the directory',
    body: 'Hi.',
    to: 'gardener',
    receiverState: 'waiting',
    replyTo: null,
    refusal: { reason: 'unknown_task', taskID: 'gardener' },
  },
  {
    label: 'a listed task with no row',
    body: 'Hi.',
    to: 'conversation',
    receiverState: null,
    replyTo: null,
    refusal: { reason: 'unknown_task', taskID: 'conversation' },
  },
  {
    label: 'a task that is done',
    body: 'Hi.',
    to: 'conversation',
    receiverState: 'done',
    replyTo: null,
    refusal: { reason: 'finished', taskID: 'conversation' },
  },
  {
    label: 'a task that failed',
    body: 'Hi.',
    to: 'conversation',
    receiverState: 'failed',
    replyTo: null,
    refusal: { reason: 'finished', taskID: 'conversation' },
  },
  {
    label: 'a reply to an unknown message',
    body: 'Hi.',
    to: 'conversation',
    receiverState: 'waiting',
    replyTo: 'w7tn4c9rhz',
    refusal: { reason: 'unknown_reply', messageID: 'w7tn4c9rhz' },
  },
] as const)('it refuses $label', (row) => {
  expect(
    planTaskMessage(
      {
        from: 'planner',
        to: row.to,
        kind: 'chat',
        body: row.body,
        replyTo: row.replyTo,
        wake: true,
      },
      {
        senderHop: 0,
        receiverState: row.receiverState,
        isReplyToKnown: false,
        isAnswerToOpenWait: false,
      },
      {
        directory: [
          {
            taskID: 'planner',
            name: 'Planner',
            brief: 'Plans.',
            wakeable: true,
            speaker: 'plain_task',
          },
          {
            taskID: 'conversation',
            name: 'Conversation',
            brief: 'Talks.',
            wakeable: true,
            speaker: 'conversation',
          },
        ],
        hopLimit: 20,
      },
    ),
  ).toStrictEqual({ status: 'refused', refusal: row.refusal });
});

test('it wakes an asleep receiver for a reply to a question of its own that is still open', () => {
  expect(
    planTaskMessage(
      {
        from: 'conversation',
        to: 'sweeper',
        kind: 'reply',
        body: 'Tuesday is free.',
        replyTo: 'M42',
        wake: true,
      },
      {
        senderHop: 1,
        receiverState: 'waiting',
        isReplyToKnown: true,
        isAnswerToOpenWait: true,
      },
      {
        directory: [
          {
            taskID: 'sweeper',
            name: 'Sweeper',
            brief: 'Saves.',
            wakeable: false,
            speaker: 'plain_task',
          },
        ],
        hopLimit: 20,
      },
    ),
  ).toStrictEqual({
    status: 'send',
    hop: 2,
    woke: true,
    hold: 'none',
    opensWait: false,
  });
});
