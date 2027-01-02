import { expect, test } from 'bun:test';
import type { OutputOf } from '@heynixie/contract';
import { waitFor } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import invariant from 'tiny-invariant';
import type { ActionRecord } from '../../../system/activity/types.ts';
import { buildMockActionRecord } from '../../../system/test-utils/build-mock-action-record.ts';
import { buildMockQuestion } from '../../../system/test-utils/build-mock-question.ts';
import { buildStubNixie } from '../../../system/test-utils/build-stub-nixie.ts';
import { render } from '../../../system/test-utils/render.tsx';
import { ConversationControls } from './conversation-controls.tsx';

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
    render: (
      hasTurn = false,
      inboxIDs: readonly string[] = ['conversation'],
      threadID = 'conversation',
    ) =>
      render(
        <ConversationControls isOpen hasTurn={hasTurn} inboxIDs={inboxIDs} threadID={threadID} />,
        {
          nixie: stub.nixie,
          modules: [{ name: 'garden', timerTriggers: ['garden.dawn', 'garden.dusk'] }],
        },
      ),

    // each press that changed something, in order
    readPresses: () =>
      stub.calls
        .filter((call) => call.clientActionID !== undefined)
        .map((call) => ({ operation: call.operation, input: call.input })),
  };
}

test('it stops the turn and lets you cancel a queued send and a timer separately', async () => {
  const ctx = setupTest();

  ctx.updateActivity([
    buildMockActionRecord({
      id: 'queued-action',
      summary: { sentence: 'Send the weather report', fields: [] },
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
      note: 'Open the greenhouse',
      agentID: null,
      setBy: 'Robin',
      waitsFor: 'at sunrise',
      nextAt: null,
    },
  ]);

  const rendered = ctx.render(true);

  const stop = await rendered.findByRole('button', { name: 'Stop now' });

  await ctx.user.click(stop);
  await ctx.user.click(rendered.getByRole('button', { name: 'Stop thread' }));

  await waitFor(() => {
    expect(ctx.readPresses()).toStrictEqual([
      { operation: 'kernel.pause', input: { only: ctx.wholeThread } },
      { operation: 'kernel.pause', input: { only: ctx.conversation } },
      { operation: 'conversation.stop', input: { threadID: 'conversation', sendIDs: [] } },
    ]);
  });

  const cancelSend = await rendered.findByRole('button', {
    name: 'Cancel outgoing send, Send the weather report',
  });

  await ctx.user.click(cancelSend);
  await rendered.findByText('Send cancellation recorded.');

  expect(rendered.getByText('Set by Robin · at sunrise')).toBeVisible();

  await ctx.user.click(rendered.getByRole('button', { name: 'Cancel timer, Open the greenhouse' }));
  await rendered.findByText('Timer cancelled.');

  expect(ctx.readPresses()).toStrictEqual([
    { operation: 'kernel.pause', input: { only: ctx.wholeThread } },
    { operation: 'kernel.pause', input: { only: ctx.conversation } },
    { operation: 'conversation.stop', input: { threadID: 'conversation', sendIDs: [] } },
    {
      operation: 'conversation.stop',
      input: { threadID: 'conversation', sendIDs: ['queued-post'] },
    },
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

  const rendered = ctx.render(false, ['conversation', 'second-inbox']);

  const cancels = await rendered.findAllByRole('button', { name: /Cancel outgoing send/u });

  const [, second] = cancels;

  invariant(second !== undefined, 'the second agent’s send is listed');

  await ctx.user.click(second);
  await rendered.findByText('Send cancellation recorded.');

  expect({ listed: cancels.length, presses: ctx.readPresses() }).toStrictEqual({
    listed: 2,
    presses: [
      {
        operation: 'conversation.stop',
        input: { threadID: 'conversation', sendIDs: ['second-letter'] },
      },
    ],
  });
});

test('it pauses and resumes every agent of the conversation', async () => {
  const ctx = setupTest();
  const rendered = ctx.render();

  const pause = await rendered.findByRole('button', { name: 'Pause thread' });

  ctx.updateHolds([{ subject: ctx.conversation, reason: 'kernel.paused', sinceMs: 1000 }]);

  await ctx.user.click(pause);

  const resume = await rendered.findByRole('button', { name: 'Resume thread' });

  ctx.updateHolds([]);

  await ctx.user.click(resume);
  await rendered.findByRole('button', { name: 'Pause thread' });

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

  await rendered.findByRole('button', { name: 'Pause thread' });

  expect(rendered.getAllByRole('button').map((button) => button.textContent)).toStrictEqual([
    'Pause thread',
    'Stop now',
  ]);
});

test('it says Paused and offers Resume once a stop holds the conversation', async () => {
  const ctx = setupTest();
  const rendered = ctx.render();

  const stop = await rendered.findByRole('button', { name: 'Stop now' });

  ctx.updateHolds([{ subject: ctx.wholeThread, reason: 'kernel.paused', sinceMs: 1000 }]);

  await ctx.user.click(stop);
  await ctx.user.click(rendered.getByRole('button', { name: 'Stop thread' }));

  const status = await rendered.findByRole('status');

  await rendered.findByRole('button', { name: 'Resume thread' });

  expect({
    status: status.textContent,
    buttons: rendered.getAllByRole('button').map((button) => button.textContent),
  }).toStrictEqual({ status: 'Paused', buttons: ['Resume thread', 'Stop now'] });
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
  }).toStrictEqual({ status: words, buttons: ['Resume thread', 'Stop now'] });
});

test('it offers no Resume in a restored store that is paused too', async () => {
  const ctx = setupTest();
  const everything = { type: 'kernel.everything', id: 'everything' };

  ctx.updateHolds([
    { subject: everything, reason: 'kernel.paused', sinceMs: 1000 },
    { subject: everything, reason: 'kernel.restored', sinceMs: 2000 },
  ]);

  const rendered = ctx.render();

  await rendered.findByRole('button', { name: 'Stop now' });

  expect(rendered.queryByRole('button', { name: 'Resume thread' })).toBeNull();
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

  const resume = await rendered.findByRole('button', { name: 'Resume thread' });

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
      'Pause thread',
      'Stop now',
    ]);
  });

  expect(ctx.readPresses()).toStrictEqual([
    { operation: 'kernel.resume', input: { only: ctx.wholeThread } },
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

  const pause = await rendered.findByRole('button', { name: 'Pause thread' });

  await ctx.user.click(pause);

  const alert = await rendered.findByRole('alert');

  expect(alert).toHaveTextContent(/^The pause did not finish\./u);
});

test('it keeps the conversation running when you turn the stop down', async () => {
  const ctx = setupTest();
  const rendered = ctx.render();

  const stop = await rendered.findByRole('button', { name: 'Stop now' });

  await ctx.user.click(stop);

  const keep = await rendered.findByRole('button', { name: 'Cancel' });

  expect(keep).toHaveFocus();

  await ctx.user.click(keep);

  expect(rendered.queryByRole('dialog', { name: 'Stop this thread?' })).toBeNull();
  expect(ctx.readPresses()).toStrictEqual([]);
});

test('it pauses, stops, cancels and resumes the thread on the page alone', async () => {
  const ctx = setupTest();
  const orchard = { type: 'conversation.thread', id: 'orchard' };

  ctx.stub.updateValue('threads.list-waits', [
    {
      triggerID: 'orchard-timer',
      threadID: 'orchard',
      on: 'garden.dusk',
      match: {},
      windowMinutes: 0,
      until: null,
      setAtMs: 1000,
      lastWakeAtMs: null,
      canFire: true,
      broken: null,
      note: null,
      agentID: null,
      setBy: 'Robin',
      waitsFor: null,
      nextAt: null,
    },
    {
      triggerID: 'elsewhere-timer',
      threadID: 'conversation',
      on: 'garden.dawn',
      match: {},
      windowMinutes: 0,
      until: null,
      setAtMs: 1000,
      lastWakeAtMs: null,
      canFire: true,
      broken: null,
      note: null,
      agentID: null,
      setBy: 'Robin',
      waitsFor: null,
      nextAt: null,
    },
  ]);

  const rendered = ctx.render(false, ['orchard-inbox'], 'orchard');

  const stop = await rendered.findByRole('button', { name: 'Stop now' });

  ctx.updateHolds([{ subject: orchard, reason: 'kernel.paused', sinceMs: 1000 }]);

  await ctx.user.click(stop);
  await ctx.user.click(rendered.getByRole('button', { name: 'Stop thread' }));

  const resume = await rendered.findByRole('button', { name: 'Resume thread' });
  const cancels = await rendered.findAllByRole('button', { name: /Cancel timer/u });

  ctx.updateHolds([]);

  await ctx.user.click(resume);
  await rendered.findByRole('button', { name: 'Pause thread' });

  expect({ timers: cancels.length, presses: ctx.readPresses() }).toStrictEqual({
    timers: 1,
    presses: [
      { operation: 'kernel.pause', input: { only: orchard } },
      { operation: 'conversation.stop', input: { threadID: 'orchard', sendIDs: [] } },
      { operation: 'kernel.resume', input: { only: orchard } },
    ],
  });
});

test('it counts an ordinary thread as let through once you resumed it past a pause of all of nixie', async () => {
  const ctx = setupTest();

  ctx.updateHolds([
    {
      subject: { type: 'kernel.everything', id: 'everything' },
      reason: 'kernel.paused',
      sinceMs: 1000,
    },
  ]);

  ctx.updateActivity([
    buildMockActionRecord({
      operation: 'kernel.resume',
      summary: { sentence: 'Resume conversation.thread orchard.', fields: [] },
    }),
  ]);

  const rendered = ctx.render(false, ['orchard-inbox'], 'orchard');

  await rendered.findByRole('button', { name: 'Pause thread' });

  expect(rendered.getAllByRole('button').map((button) => button.textContent)).toStrictEqual([
    'Pause thread',
    'Stop now',
  ]);
});

test('it shows empty outgoing sends and timers without another press', async () => {
  const ctx = setupTest();
  const rendered = ctx.render();

  await rendered.findByText('No outgoing sends waiting.');

  expect(rendered.getByText('No timers set by agents.')).toBeVisible();
});

test('it lets you retry reading timers without hiding outgoing sends', async () => {
  const ctx = setupTest();

  ctx.stub.updateResult('threads.list-waits', { kind: 'invalid', issues: [] });

  const rendered = ctx.render();

  const retry = await rendered.findByRole('button', { name: 'Retry timers' });

  ctx.stub.updateValue('threads.list-waits', []);

  await ctx.user.click(retry);

  const empty = await rendered.findByText('No timers set by agents.');

  expect(empty).toBeVisible();
  expect(rendered.getByText('No outgoing sends waiting.')).toBeVisible();
});

test('it leaves outgoing sends and timers unread while options are closed', async () => {
  const ctx = setupTest();

  const rendered = render(
    <ConversationControls
      threadID="conversation"
      hasTurn={false}
      inboxIDs={['conversation']}
      isOpen={false}
    />,
    { nixie: ctx.stub.nixie },
  );

  await rendered.findByRole('button', { name: 'Pause thread' });

  expect(ctx.stub.calls.map((call) => call.operation)).not.toIncludeAnyMembers([
    'threads.list-waits',
    'kernel.activity',
  ]);
});

test('it shows outgoing sends after a failed read without losing the timer list', async () => {
  const ctx = setupTest();

  ctx.stub.updateResult('kernel.activity', { kind: 'invalid', issues: [] });

  const rendered = ctx.render();

  const retry = await rendered.findByRole('button', { name: 'Retry outgoing sends' });

  ctx.updateActivity([]);

  await ctx.user.click(retry);

  const empty = await rendered.findByText('No outgoing sends waiting.');

  expect(empty).toBeVisible();
  expect(rendered.getByText('No timers set by agents.')).toBeVisible();
});
