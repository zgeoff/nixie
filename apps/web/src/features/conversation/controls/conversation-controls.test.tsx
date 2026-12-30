import { expect, onTestFinished, test } from 'bun:test';
import type { OutputOf } from '@heynixie/contract';
import { focusManager, onlineManager, useQueryClient } from '@tanstack/react-query';
import { act, waitFor, within } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import invariant from 'tiny-invariant';
import { buildOperationKey } from '../../../system/act/build-operation-query.ts';
import { readAgain } from '../../../system/act/read-again.ts';
import type { ActionRecord } from '../../../system/activity/types.ts';
import { buildMockActionRecord } from '../../../system/test-utils/build-mock-action-record.ts';
import { buildMockQuestion } from '../../../system/test-utils/build-mock-question.ts';
import { buildStubNixie } from '../../../system/test-utils/build-stub-nixie.ts';
import { render } from '../../../system/test-utils/render.tsx';
import { pickField } from '../../../system/utils/pick-field.ts';
import { ConversationControls } from './conversation-controls.tsx';
import { formatStopPreview } from './format-stop-preview.ts';

function setupTest() {
  const stub = buildStubNixie({
    'kernel.pause': null,
    'kernel.resume': null,
    'conversation.stop': { stopped: [] },
    'threads.list-waits': [],
    'threads.stop-wait': { stopped: true },
  });

  const updateHolds = (holds: OutputOf<'kernel.status'>['holds']): void => {
    stub.updateValue('kernel.status', { holds, failing: [], leftOut: [], refusedPlaces: [] });
  };

  const updateActivity = (records: readonly ActionRecord[]): void => {
    stub.updateValue('kernel.activity', {
      records,
      nextAfterSeq: 9,
      nextBeforeSeq: null,
      hasMore: false,
      isStoppedEarly: false,
    });
  };

  updateHolds([]);
  updateActivity([]);

  return {
    stub,
    updateHolds,
    updateActivity,
    user: userEvent.setup(),
    conversation: { type: 'threads.thread', id: 'conversation' },

    // what every agent of the conversation works for
    wholeThread: { type: 'conversation.thread', id: 'conversation' },
    render: (hasTurn = false, isOrdinary = false, inboxIDs?: readonly string[]) =>
      render(
        <ConversationControls hasTurn={hasTurn} inboxIDs={inboxIDs} isOrdinary={isOrdinary} />,
        {
          nixie: stub.nixie,
          modules: [{ name: 'garden', timerTriggers: ['garden.dawn', 'garden.dusk'] }],
        },
      ),

    waitForPreview: async (rendered: ReturnType<typeof render>, approvals: readonly string[]) => {
      const expected = formatStopPreview([], approvals);

      await waitFor(() => {
        const group = rendered.getByRole('group', { name: 'Stop the conversation' });

        const lines = within(group)
          .getAllByRole('paragraph')
          .map((line) => line.textContent);

        expect(lines).toStrictEqual([...expected]);
      });
    },

    // each press that changed something, in order
    readPresses: () =>
      stub.calls
        .filter((call) => call.clientActionID !== undefined)
        .map((call) => ({ operation: call.operation, input: call.input })),
  };
}

test('it stops the ordinary turn and lets you cancel a queued send and a timer separately', async () => {
  const ctx = setupTest();

  ctx.updateActivity([
    buildMockActionRecord({
      id: 'queued-action',
      operation: 'mail.send',
      cause: [ctx.conversation],
      sends: [{ sendID: 'queued-post', outcome: 'pending', state: 'queued' }],
    }),
    buildMockActionRecord({
      id: 'waiting-action',
      operation: 'calendar.create',
      cause: [ctx.conversation],
      result: 'asked',
    }),
  ]);

  ctx.stub.updateValue('kernel.questions', [
    buildMockQuestion({ actionID: 'waiting-action', operation: 'calendar.create' }),
  ]);

  ctx.stub.updateValue('threads.list-waits', [
    {
      triggerID: 'morning-timer',
      threadID: 'conversation',
      on: 'garden.dawn',
      match: {},
      windowMinutes: 0,
      until: null,
      setAtMs: 1000,
      lastWakeAtMs: null,
      canFire: true,
      broken: null,
    },
  ]);

  const rendered = ctx.render(true, true);

  const stop = await rendered.findByRole('button', { name: 'Stop' });

  await ctx.user.click(stop);
  await ctx.user.click(rendered.getByRole('button', { name: 'Stop the conversation' }));

  await waitFor(() => {
    expect(ctx.readPresses()).toStrictEqual([
      { operation: 'kernel.pause', input: { only: ctx.wholeThread } },
      { operation: 'kernel.pause', input: { only: ctx.conversation } },
      { operation: 'conversation.stop', input: { sendIDs: [] } },
    ]);
  });

  await ctx.user.click(rendered.getByText('Queued sends and timers'));

  const cancelSend = await rendered.findByRole('button', { name: 'Cancel queued send' });

  await ctx.user.click(cancelSend);
  await rendered.findByText('Send cancellation recorded.');
  await ctx.user.click(rendered.getByRole('button', { name: 'Cancel timer' }));
  await rendered.findByText('Timer cancelled.');

  expect(ctx.readPresses()).toStrictEqual([
    { operation: 'kernel.pause', input: { only: ctx.wholeThread } },
    { operation: 'kernel.pause', input: { only: ctx.conversation } },
    { operation: 'conversation.stop', input: { sendIDs: [] } },
    { operation: 'conversation.stop', input: { sendIDs: ['queued-post'] } },
    { operation: 'threads.stop-wait', input: { triggerID: 'morning-timer' } },
  ]);
});

test('it lists the queued send of each agent once, and cancels the one you pick', async () => {
  const ctx = setupTest();

  ctx.updateActivity([
    buildMockActionRecord({
      id: 'first-action',
      operation: 'mail.send',
      cause: [ctx.conversation],
      sends: [{ sendID: 'first-letter', outcome: 'pending', state: 'queued' }],
    }),
    buildMockActionRecord({
      id: 'second-action',
      operation: 'mail.send',
      cause: [{ type: 'threads.thread', id: 'second-inbox' }],
      sends: [{ sendID: 'second-letter', outcome: 'pending', state: 'queued' }],
    }),
  ]);

  const rendered = ctx.render(false, true, ['conversation', 'second-inbox']);

  const panel = await rendered.findByText('Queued sends and timers');

  await ctx.user.click(panel);

  const cancels = await rendered.findAllByRole('button', { name: 'Cancel queued send' });

  const [, second] = cancels;

  invariant(second !== undefined, 'the second agent’s send is listed');

  await ctx.user.click(second);
  await rendered.findByText('Send cancellation recorded.');

  expect({ listed: cancels.length, presses: ctx.readPresses() }).toStrictEqual({
    listed: 2,
    presses: [{ operation: 'conversation.stop', input: { sendIDs: ['second-letter'] } }],
  });
});

test('it pauses and resumes every agent of an ordinary conversation', async () => {
  const ctx = setupTest();
  const rendered = ctx.render(false, true);

  const pause = await rendered.findByRole('button', { name: 'Pause' });

  ctx.updateHolds([{ subject: ctx.conversation, reason: 'kernel.paused', sinceMs: 1000 }]);

  await ctx.user.click(pause);

  const resume = await rendered.findByRole('button', { name: 'Resume' });

  ctx.updateHolds([]);

  await ctx.user.click(resume);
  await rendered.findByRole('button', { name: 'Pause' });

  expect(ctx.readPresses()).toStrictEqual([
    { operation: 'kernel.pause', input: { only: ctx.wholeThread } },
    { operation: 'kernel.pause', input: { only: ctx.conversation } },
    { operation: 'kernel.resume', input: { only: ctx.wholeThread } },
    { operation: 'kernel.resume', input: { only: ctx.conversation } },
  ]);
});

test('it offers Pause and Stop while nothing holds the conversation', async () => {
  const ctx = setupTest();
  const rendered = ctx.render();

  await rendered.findByRole('button', { name: 'Pause' });

  expect(rendered.getAllByRole('button').map((button) => button.textContent)).toStrictEqual([
    'Pause',
    'Stop',
  ]);
});

test('it offers only Restart once a stop holds the conversation', async () => {
  const ctx = setupTest();

  ctx.updateHolds([{ subject: ctx.conversation, reason: 'kernel.paused', sinceMs: 1000 }]);

  ctx.updateActivity([
    buildMockActionRecord({
      operation: 'conversation.stop',
      summary: { sentence: 'Stop the conversation', fields: [] },
    }),
  ]);

  const rendered = ctx.render();

  const status = await rendered.findByRole('status');

  expect({
    status: status.textContent,
    buttons: rendered.getAllByRole('button').map((button) => button.textContent),
  }).toStrictEqual({ status: 'Stopped', buttons: ['Restart'] });
});

test.each([
  ['Paused', false],
  ['Pause requested', true],
] as const)('it says %s under a pause of the conversation', async (words, hasTurn) => {
  const ctx = setupTest();

  ctx.updateHolds([{ subject: ctx.conversation, reason: 'kernel.paused', sinceMs: 1000 }]);

  const rendered = ctx.render(hasTurn);

  const status = await rendered.findByRole('status');

  expect({
    status: status.textContent,
    buttons: rendered.getAllByRole('button').map((button) => button.textContent),
  }).toStrictEqual({ status: words, buttons: ['Resume', 'Stop'] });
});

test('it restarts a stopped conversation', async () => {
  const ctx = setupTest();

  ctx.updateHolds([{ subject: ctx.conversation, reason: 'kernel.paused', sinceMs: 1000 }]);

  ctx.updateActivity([
    buildMockActionRecord({
      operation: 'conversation.stop',
      summary: { sentence: 'Stop the conversation', fields: [] },
    }),
  ]);

  const rendered = ctx.render();

  const restart = await rendered.findByRole('button', { name: 'Restart' });

  ctx.updateHolds([]);

  await ctx.user.click(restart);
  await rendered.findByRole('button', { name: 'Pause' });

  expect(ctx.readPresses()).toStrictEqual([
    { operation: 'kernel.resume', input: { only: ctx.conversation } },
  ]);
});

test('it offers no Resume in a restored store that is paused too', async () => {
  const ctx = setupTest();
  const everything = { type: 'kernel.everything', id: 'everything' };

  ctx.updateHolds([
    { subject: everything, reason: 'kernel.paused', sinceMs: 1000 },
    { subject: everything, reason: 'kernel.restored', sinceMs: 2000 },
  ]);

  const rendered = ctx.render();

  await rendered.findByRole('button', { name: 'Stop' });

  expect(rendered.queryByRole('button', { name: 'Resume' })).toBeNull();
});

test('it lets the conversation through a pause of all of nixie with its own Resume', async () => {
  const ctx = setupTest();

  ctx.updateHolds([
    {
      subject: { type: 'kernel.everything', id: 'everything' },
      reason: 'kernel.paused',
      sinceMs: 1000,
    },
  ]);

  const rendered = ctx.render();

  const resume = await rendered.findByRole('button', { name: 'Resume' });

  // nixie keeps the pause, and its record tells that the conversation was let through
  ctx.updateActivity([
    buildMockActionRecord({
      operation: 'kernel.resume',
      summary: { sentence: 'Resume threads.thread conversation.', fields: [] },
    }),
  ]);

  await ctx.user.click(resume);

  await waitFor(() => {
    expect(rendered.getAllByRole('button').map((button) => button.textContent)).toStrictEqual([
      'Pause',
      'Stop',
    ]);
  });

  expect(ctx.readPresses()).toStrictEqual([
    { operation: 'kernel.resume', input: { only: ctx.conversation } },
  ]);
});

test('it says that a control did not finish', async () => {
  const ctx = setupTest();

  ctx.stub.updateResult('kernel.pause', {
    kind: 'failed',
    actionID: 'action-1',
    reason: 'the disk is full',
  });

  const rendered = ctx.render();

  const pause = await rendered.findByRole('button', { name: 'Pause' });

  await ctx.user.click(pause);

  const alert = await rendered.findByRole('alert');

  expect(alert).toHaveTextContent(/^The pause did not finish\./u);
});

test('it holds the stop until the actions it cancels load, and loads them again after a failure', async () => {
  const ctx = setupTest();

  ctx.stub.updateResult('kernel.activity', {
    kind: 'failed',
    actionID: 'action-1',
    reason: 'the disk is full',
  });

  const rendered = ctx.render();

  const stop = await rendered.findByRole('button', { name: 'Stop' });

  await ctx.user.click(stop);

  const reload = await rendered.findByRole('button', { name: 'Load them again' });

  const wasOff = rendered
    .getByRole('button', { name: 'Stop the conversation' })
    .hasAttribute('disabled');

  ctx.updateActivity([
    buildMockActionRecord({
      operation: 'mail.send',
      cause: [ctx.conversation],
      sends: [{ sendID: 'send-1', outcome: 'pending', state: 'queued' }],
    }),
  ]);

  await ctx.user.click(reload);
  await rendered.findByText('When this list loaded, 1 action was queued — mail.send.');

  expect(wasOff).toBeTrue();
  expect(rendered.getByRole('button', { name: 'Stop the conversation' })).toBeEnabled();
});

test('it holds the conversation, stops its own sends that it listed, and ends each timer that would wake it', async () => {
  const ctx = setupTest();

  ctx.updateActivity([
    buildMockActionRecord({
      id: 'action-1',
      operation: 'mail.send',
      cause: [ctx.conversation],
      sends: [{ sendID: 'send-1', outcome: 'pending', state: 'queued' }],
    }),
    buildMockActionRecord({
      id: 'action-2',
      operation: 'calendar.create',
      cause: [{ type: 'threads.thread', id: 'task-1' }],
      sends: [{ sendID: 'send-2', outcome: 'pending', state: 'queued' }],
    }),
  ]);

  const wait = {
    match: {},
    windowMinutes: 0,
    until: null,
    setAtMs: 1000,
    lastWakeAtMs: null,
    canFire: true,
    broken: null,
  } as const;

  ctx.stub.updateValue('threads.list-waits', [
    { ...wait, triggerID: 'timer-1', threadID: 'conversation', on: 'garden.dawn' },
    { ...wait, triggerID: 'timer-2', threadID: 'conversation', on: 'garden.dusk' },
    { ...wait, triggerID: 'mail-1', threadID: 'conversation', on: 'mail.arrived' },
    { ...wait, triggerID: 'timer-3', threadID: 'task-1', on: 'garden.dawn' },
  ]);

  const rendered = ctx.render();

  const stop = await rendered.findByRole('button', { name: 'Stop' });

  await ctx.user.click(stop);
  await rendered.findByText('When this list loaded, 1 action was queued — mail.send.');
  await ctx.user.click(rendered.getByRole('button', { name: 'Stop the conversation' }));

  await waitFor(() => {
    expect(rendered.queryByRole('group', { name: 'Stop the conversation' })).toBeNull();
  });

  expect(ctx.readPresses()).toStrictEqual([
    { operation: 'kernel.pause', input: { only: ctx.conversation } },
    { operation: 'conversation.stop', input: { sendIDs: ['send-1'] } },
    { operation: 'threads.stop-wait', input: { triggerID: 'timer-1' } },
    { operation: 'threads.stop-wait', input: { triggerID: 'timer-2' } },
  ]);
});

test('it previews a held approval and leaves cancellation to Stop', async () => {
  const ctx = setupTest();

  ctx.updateHolds([{ subject: ctx.conversation, reason: 'kernel.paused', sinceMs: 1000 }]);

  ctx.stub.updateValueByInput('kernel.activity', (input) => ({
    records:
      pickField(pickField(input, 'about'), 'type') === 'kernel.question'
        ? [
            buildMockActionRecord({ id: 'invalid', operation: 'kernel.answer', atMs: 4000 }),
            buildMockActionRecord({ id: 'answer-1', operation: 'kernel.answer', atMs: 3000 }),
          ].filter(() => pickField(pickField(input, 'about'), 'id') === 'question-1')
        : ['action-1', 'action-2'].map((id) =>
            buildMockActionRecord({
              id,
              operation: 'web.fetch',
              cause: [ctx.conversation],
              result: 'asked',
            }),
          ),
    nextAfterSeq: 9,
    nextBeforeSeq: null,
    hasMore: false,
    isStoppedEarly: false,
  }));

  ctx.stub.updateValue('kernel.questions', [
    buildMockQuestion({ operation: 'web.fetch', askedAtMs: 2000 }),
    buildMockQuestion({
      id: 'question-2',
      actionID: 'action-2',
      operation: 'web.fetch',
      askedAtMs: 2000,
    }),
  ]);

  ctx.stub.updateValueByInput('kernel.result', (input) => ({
    result: { kind: 'done', actionID: 'invalid', value: { kind: 'invalid-edit' } },
    input: { kind: 'present', value: {} },
    ...(pickField(input, 'actionID') === 'answer-1'
      ? {
          result: { kind: 'done', actionID: 'answer-1', value: { kind: 'held', by: [] } },
          input: { kind: 'present', value: { questionID: 'question-1', choice: 'approve' } },
        }
      : {}),
  }));

  const rendered = ctx.render();

  const stop = await rendered.findByRole('button', { name: 'Stop' });

  await ctx.user.click(stop);
  await rendered.findByText('When this list loaded, 1 action was queued — web.fetch.');
  await ctx.user.click(rendered.getByRole('button', { name: 'Stop the conversation' }));

  await waitFor(() => {
    expect(rendered.queryByRole('group', { name: 'Stop the conversation' })).toBeNull();
  });

  expect(ctx.readPresses()).toStrictEqual([
    { operation: 'kernel.pause', input: { only: ctx.conversation } },
    { operation: 'conversation.stop', input: { sendIDs: [] } },
  ]);
});

test('it asks again when an approval came to be held after the preview', async () => {
  const ctx = setupTest();
  const rendered = ctx.render();

  const stop = await rendered.findByRole('button', { name: 'Stop' });

  await ctx.user.click(stop);
  await ctx.waitForPreview(rendered, []);

  ctx.stub.updateValueByInput('kernel.activity', (input) => ({
    records: [
      pickField(pickField(input, 'about'), 'type') === 'kernel.question'
        ? buildMockActionRecord({ id: 'answer-1', operation: 'kernel.answer' })
        : buildMockActionRecord({
            id: 'action-1',
            operation: 'web.fetch',
            cause: [ctx.conversation],
            result: 'asked',
          }),
    ],
    nextAfterSeq: 9,
    nextBeforeSeq: null,
    hasMore: false,
    isStoppedEarly: false,
  }));

  ctx.stub.updateValue('kernel.questions', [buildMockQuestion({ operation: 'web.fetch' })]);

  ctx.stub.updateValue('kernel.result', {
    result: { kind: 'done', actionID: 'answer-1', value: { kind: 'held', by: [] } },
    input: { kind: 'present', value: { questionID: 'question-1', choice: 'approve' } },
  });

  await ctx.user.click(rendered.getByRole('button', { name: 'Stop the conversation' }));
  await ctx.waitForPreview(rendered, ['web.fetch']);

  expect(rendered.getByRole('group', { name: 'Stop the conversation' })).toHaveTextContent(
    'web.fetch',
  );

  expect(ctx.readPresses()).toStrictEqual([]);
});

test('it never confirms from the cached preview when live catch-up cancels the last read', async () => {
  const ctx = setupTest();
  const queryKey = buildOperationKey('kernel.activity');

  const CatchUp = () => {
    const client = useQueryClient();

    return (
      <button
        type="button"
        onClick={() => {
          void readAgain(client, queryKey);
        }}
      >
        Catch up
      </button>
    );
  };

  const rendered = render(
    <>
      <ConversationControls hasTurn={false} />
      <CatchUp />
    </>,
    { nixie: ctx.stub.nixie },
  );

  const stop = await rendered.findByRole('button', { name: 'Stop' });

  await ctx.user.click(stop);
  await ctx.waitForPreview(rendered, []);

  const read = ctx.stub.hold('kernel.activity');

  await ctx.user.click(rendered.getByRole('button', { name: 'Stop the conversation' }));
  await ctx.user.click(rendered.getByRole('button', { name: 'Catch up' }));

  read.resolve();

  await waitFor(() => {
    expect(rendered.getByRole('button', { name: 'Stop the conversation' })).toBeEnabled();
  });

  expect(ctx.readPresses()).toStrictEqual([]);
});

test('it keeps the conversation running when the final read fails', async () => {
  const ctx = setupTest();
  const rendered = ctx.render();

  const stop = await rendered.findByRole('button', { name: 'Stop' });

  await ctx.user.click(stop);
  await ctx.waitForPreview(rendered, []);

  ctx.stub.updateResult('kernel.activity', {
    kind: 'failed',
    actionID: 'action-1',
    reason: 'the disk is full',
  });

  await ctx.user.click(rendered.getByRole('button', { name: 'Stop the conversation' }));
  await rendered.findByRole('button', { name: 'Load them again' });

  expect(ctx.readPresses()).toStrictEqual([]);
  expect(rendered.getByRole('button', { name: 'Stop the conversation' })).toBeDisabled();
  expect(rendered.getByRole('button', { name: 'Keep it running' })).toBeEnabled();
});

test('it honours Keep it running when the final read waits for the network', async () => {
  const ctx = setupTest();
  const rendered = ctx.render();

  const stop = await rendered.findByRole('button', { name: 'Stop' });

  await ctx.user.click(stop);
  await ctx.waitForPreview(rendered, []);

  const read = ctx.stub.hold('kernel.activity');

  onTestFinished(() => {
    onlineManager.setOnline(true);
    read.resolve();
  });

  onlineManager.setOnline(false);

  await ctx.user.click(rendered.getByRole('button', { name: 'Stop the conversation' }));
  await ctx.user.click(rendered.getByRole('button', { name: 'Keep it running' }));

  await act(() => {
    onlineManager.setOnline(true);
    read.resolve();

    return read.promise;
  });

  expect(rendered.queryByRole('group', { name: 'Stop the conversation' })).toBeNull();
  expect(ctx.readPresses()).toStrictEqual([]);
});

test('it accepts a stop while the page refreshes the actions in the background', async () => {
  const ctx = setupTest();
  const rendered = ctx.render();

  const stop = await rendered.findByRole('button', { name: 'Stop' });

  await ctx.user.click(stop);
  await ctx.waitForPreview(rendered, []);

  const read = ctx.stub.hold('kernel.activity');

  onTestFinished(() => {
    focusManager.setFocused(undefined);
    read.resolve();
  });

  focusManager.setFocused(false);

  act(() => {
    focusManager.setFocused(true);
  });

  await waitFor(() => {
    expect(ctx.stub.calls.filter((call) => call.operation === 'kernel.activity')).toHaveLength(2);
  });

  await ctx.user.dblClick(rendered.getByRole('button', { name: 'Stop the conversation' }));

  read.resolve();

  await waitFor(() => {
    expect(rendered.queryByRole('group', { name: 'Stop the conversation' })).toBeNull();
  });

  expect(ctx.readPresses().map((press) => press.operation)).toStrictEqual([
    'kernel.pause',
    'conversation.stop',
  ]);
});

test('it keeps confirmation and dismissal from racing during the last read', async () => {
  const ctx = setupTest();
  const rendered = ctx.render();

  const stop = await rendered.findByRole('button', { name: 'Stop' });

  await ctx.user.click(stop);
  await rendered.findByText('Nothing was queued when this list loaded.');

  const read = ctx.stub.hold('kernel.activity');

  await ctx.user.click(rendered.getByRole('button', { name: 'Stop the conversation' }));

  await waitFor(() => {
    expect(rendered.getByRole('button', { name: 'Keep it running' })).toBeDisabled();
  });

  read.resolve();

  await waitFor(() => {
    expect(rendered.queryByRole('group', { name: 'Stop the conversation' })).toBeNull();
  });
});

test('it asks again when a send joined the queue while the confirmation was open', async () => {
  const ctx = setupTest();
  const rendered = ctx.render();

  const stop = await rendered.findByRole('button', { name: 'Stop' });

  await ctx.user.click(stop);
  await rendered.findByText('Nothing was queued when this list loaded.');

  ctx.updateActivity([
    buildMockActionRecord({
      operation: 'mail.send',
      cause: [ctx.conversation],
      sends: [{ sendID: 'send-1', outcome: 'pending', state: 'queued' }],
    }),
  ]);

  await ctx.user.click(rendered.getByRole('button', { name: 'Stop the conversation' }));
  await rendered.findByText('When this list loaded, 1 action was queued — mail.send.');

  expect(ctx.readPresses()).toStrictEqual([]);
});

test('it finishes a stop when a timer ended in the meantime', async () => {
  const ctx = setupTest();

  ctx.stub.updateValue('threads.list-waits', [
    {
      triggerID: 'timer-1',
      threadID: 'conversation',
      on: 'garden.dawn',
      match: {},
      windowMinutes: 0,
      until: null,
      setAtMs: 1000,
      lastWakeAtMs: null,
      canFire: true,
      broken: null,
    },
  ]);

  ctx.stub.updateResult('threads.stop-wait', {
    kind: 'refused',
    actionID: 'action-1',
    refusal: { kind: 'unknown-wait', sentence: 'No such trigger.' },
  });

  const rendered = ctx.render();

  const stop = await rendered.findByRole('button', { name: 'Stop' });

  await ctx.user.click(stop);
  await rendered.findByText('Nothing was queued when this list loaded.');
  await ctx.user.click(rendered.getByRole('button', { name: 'Stop the conversation' }));

  await waitFor(() => {
    expect(rendered.queryByRole('group', { name: 'Stop the conversation' })).toBeNull();
  });

  expect(rendered.queryByRole('alert')).toBeNull();
});

test('it keeps the conversation running when you turn the stop down', async () => {
  const ctx = setupTest();
  const rendered = ctx.render();

  const stop = await rendered.findByRole('button', { name: 'Stop' });

  await ctx.user.click(stop);

  const keep = await rendered.findByRole('button', { name: 'Keep it running' });

  await ctx.user.click(keep);

  expect(rendered.queryByRole('group', { name: 'Stop the conversation' })).toBeNull();
  expect(ctx.readPresses()).toStrictEqual([]);
});
