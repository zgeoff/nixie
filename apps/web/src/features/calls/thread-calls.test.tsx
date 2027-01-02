import { expect, test } from 'bun:test';
import {
  Outlet,
  RouterProvider,
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
} from '@tanstack/react-router';
import { act, waitFor, within } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { MicrophoneContext } from '../../system/microphone/microphone-context.ts';
import type { ThreadPanelProps } from '../../system/modules/types.ts';
import { buildStubMicrophone } from '../../system/test-utils/build-stub-microphone.ts';
import { buildStubNixie } from '../../system/test-utils/build-stub-nixie.ts';
import { buildStubSockets } from '../../system/test-utils/build-stub-sockets.ts';
import { buildStubTimer } from '../../system/test-utils/build-stub-timer.ts';
import { render } from '../../system/test-utils/render.tsx';
import { CallBar } from './call-bar.tsx';
import { CallBrowserContext } from './call-browser-context.ts';
import { callsModule } from './calls-module.tsx';
import { buildMockCallsRead } from './test-utils/build-mock-calls-read.ts';
import { buildStubCallBrowser } from './test-utils/build-stub-call-browser.ts';
import { ThreadCalls } from './thread-calls.tsx';

function setupTest() {
  const stub = buildStubNixie({
    'calls.read': buildMockCallsRead(),
    'calls.start': { callID: 'call-1', threadID: 'calls/call-1', parentThreadID: 'garden' },
    'calls.answer': { callID: 'call-7', threadID: 'calls/call-7', parentThreadID: 'garden' },
    'calls.hang-up': { endedBy: 'you' },
    'calls.decline': { endedBy: 'declined' },
    'threads.read': { entries: [], next: null },
  });

  const timer = buildStubTimer();
  const sockets = buildStubSockets<'calls.listen'>();
  const sound = buildStubCallBrowser();
  const microphone = buildStubMicrophone({ permission: 'granted', answer: 'allow' });

  const nixie = {
    ...stub.nixie,
    now: () => 5000 + timer.now(),
    startTimer: timer.startTimer,
    startLastingTimer: timer.startTimer,
    openSocket: sockets.openSocket,
  };

  return {
    stub,
    timer,
    sockets,
    microphone,
    user: userEvent.setup(),
    readInputs: (operation: string) =>
      stub.calls.filter((call) => call.operation === operation).map((call) => call.input),

    // The calls of a thread on its page, with the agents that take part in it.
    renderThread: (
      path: string,
      agents: ThreadPanelProps['agents'] = [{ agentID: 'agent-fern', name: 'Fern' }],
    ) => {
      const root = createRootRoute({
        component: () => (
          <>
            <CallBar />
            <Outlet />
          </>
        ),
      });

      const router = createRouter({
        history: createMemoryHistory({ initialEntries: [path] }),
        routeTree: root.addChildren([
          ...(callsModule.routes?.(root) ?? []),
          createRoute({
            getParentRoute: () => root,
            path: '$',
            component: () => <ThreadCalls agents={agents} threadID="garden" />,
          }),
        ]),
      });

      const view = render(
        <MicrophoneContext value={microphone.microphone}>
          <CallBrowserContext value={sound.browser}>
            <RouterProvider router={router} />
          </CallBrowserContext>
        </MicrophoneContext>,
        {
          nixie,
          modules: [
            { name: 'threads', linkThread: (threadID: string) => `/threads/${threadID}` },
            {
              name: 'agents',
              useThreadAgents: () => ({
                agents: agents.map((agent) => ({ ...agent, state: 'active' })),
                isError: false,
                refetch: () => {},
              }),
            },
          ],
        },
      );

      // The button waits for nixie to say how the calls stand.
      const findCallButton = () =>
        waitFor(() => {
          const button = view.getByRole('button', { name: 'Call' });

          expect(button).toBeEnabled();

          return button;
        });

      return { ...view, router, findCallButton };
    },
  };
}

test('it starts a call, shows its state and time, and hangs up', async () => {
  const ctx = setupTest();
  const rendered = ctx.renderThread('/threads/garden');

  const start = await rendered.findCallButton();

  await ctx.user.click(start);

  await waitFor(() => {
    expect(ctx.sockets.opened).toHaveLength(1);
  });

  act(() => {
    ctx.sockets.opened[0]?.accept({ callID: 'call-1' });
    ctx.sockets.opened[0]?.push('ready');
  });

  await rendered.findByText('Connected');

  const time = rendered.getByRole('timer').textContent;
  const save = rendered.getByRole('button', { name: 'Save call log' });

  expect(save).toHaveAccessibleDescription('Download timing and volume levels as JSON.');

  await ctx.user.click(rendered.getByRole('button', { name: 'Hang up' }));

  const ended = await rendered.findByText('You hung up.');

  expect({
    time,
    saves: rendered.queryAllByRole('button', { name: 'Save call log' }).length,
    ended: ended.textContent,
    again: rendered.queryAllByRole('button', { name: 'Close' }).length,
    hangUps: ctx.readInputs('calls.hang-up'),
  }).toStrictEqual({
    time: '0:00',
    saves: 1,
    ended: 'You hung up.',
    again: 1,
    hangUps: [{ callID: 'call-1' }],
  });
});

test('it opens the live call thread from Transcript and keeps call controls beside it', async () => {
  const ctx = setupTest();

  ctx.stub.updateValue('threads.read', {
    entries: [
      { messageID: 'line-3', who: 'user', atMs: 7000, text: null, isCut: false },
      {
        messageID: 'line-2',
        who: 'assistant',
        sentBy: { thread: 'calls/call-1' },
        atMs: 6000,
        text: 'Friday at nine.',
        isCut: false,
      },
      { messageID: 'line-1', who: 'user', atMs: 5000, text: 'When is the plumber?', isCut: false },
    ],
    next: null,
  });

  const rendered = ctx.renderThread('/threads/garden');

  const start = await rendered.findCallButton();

  await ctx.user.click(start);

  const show = await rendered.findByRole('link', { name: 'Transcript' });

  ctx.stub.updateValue(
    'calls.read',
    buildMockCallsRead({
      asked: {
        state: 'live',
        endedBy: null,
        isHere: true,
        wasLive: true,
        connectionID: null,
        summaryReason: null,
        threadID: 'calls/call-1',
        parentThreadID: 'garden',
        agentID: 'agent-fern',
      },
    }),
  );

  const readsBefore = ctx.readInputs('threads.read');

  await ctx.user.click(show);
  await rendered.findByText('Friday at nine.');

  expect(rendered.router.state.location.pathname).toBe('/call-transcript/call-1');
  expect(rendered.queryByRole('region', { name: 'Call' })).toBeNull();

  expect(rendered.getByRole('link', { name: 'Back to the call' })).toHaveAttribute(
    'href',
    '/threads/garden',
  );

  expect(rendered.queryByRole('link', { name: 'Back to the thread' })).toBeNull();
  expect(rendered.getByRole('button', { name: 'Hang up' })).toBeEnabled();

  await ctx.user.click(rendered.getByRole('button', { name: 'Mute' }));

  expect(rendered.getByRole('button', { name: 'Unmute' })).toBeEnabled();

  const words = rendered.getByRole('region', { name: 'Words of the call' });

  expect({
    readsBefore,
    speaker: within(words).getByText('Fern').textContent,
    count: within(words).getAllByRole('listitem').length,
    lines: words.textContent?.match(/When is the plumber\?|Friday at nine\.|— forgotten/gu),
    reads: ctx.readInputs('threads.read'),
  }).toStrictEqual({
    readsBefore: [],
    speaker: 'Fern',
    count: 3,
    lines: ['When is the plumber?', 'Friday at nine.', '— forgotten'],
    reads: [{ threadID: 'calls/call-1', limit: 50, newestFirst: true }],
  });
});

test('it keeps a forgotten line of a call gone when nixie cannot be read again', async () => {
  const ctx = setupTest();

  ctx.stub.updateValue('kernel.forget', { erasedEvents: 1 });

  ctx.stub.updateValue('threads.read', {
    entries: [
      { messageID: 'line-1', who: 'user', atMs: 5000, text: 'The gate sticks.', isCut: false },
    ],
    next: null,
  });

  const rendered = ctx.renderThread('/threads/garden');

  const start = await rendered.findCallButton();

  await ctx.user.click(start);

  const show = await rendered.findByRole('link', { name: 'Transcript' });

  ctx.stub.updateValue(
    'calls.read',
    buildMockCallsRead({
      asked: {
        state: 'live',
        endedBy: null,
        isHere: true,
        wasLive: true,
        connectionID: null,
        summaryReason: null,
        threadID: 'calls/call-1',
        parentThreadID: 'garden',
        agentID: 'agent-fern',
      },
    }),
  );

  await ctx.user.click(show);

  const actions = await rendered.findByRole('button', { name: 'Line actions' });

  await ctx.user.click(actions);

  const forget = rendered.getByRole('menuitem', { name: 'Forget' });

  ctx.stub.updateResult('threads.read', {
    kind: 'failed',
    actionID: 'action-1',
    reason: 'the store is full',
  });

  await ctx.user.click(forget);
  await ctx.user.click(rendered.getByRole('button', { name: 'Forget for good' }));
  await rendered.findByText('— forgotten');
  await ctx.user.click(rendered.getByRole('link', { name: 'Back to the call' }));

  const reopen = await rendered.findByRole('link', { name: 'Transcript' });

  await ctx.user.click(reopen);

  const words = await rendered.findByRole('region', { name: 'Words of the call' });

  expect({
    line: words.textContent?.match(/The gate sticks\.|— forgotten/gu),
    forgets: ctx.readInputs('kernel.forget'),
  }).toStrictEqual({
    line: ['— forgotten'],
    forgets: [{ subject: { type: 'threads.message', id: 'line-1' } }],
  });
});

test('it moves the focus to Close once you hang up on the page of the thread', async () => {
  const ctx = setupTest();
  const rendered = ctx.renderThread('/threads/garden');

  const start = await rendered.findCallButton();

  await ctx.user.click(start);

  const hangUp = await rendered.findByRole('button', { name: 'Hang up' });

  await ctx.user.click(hangUp);

  const close = await rendered.findByRole('button', { name: 'Close' });

  expect(close).toHaveFocus();
});

test('it calls again when you press Try again after you allow the microphone', async () => {
  const ctx = setupTest();

  ctx.microphone.setPermission('denied');

  const rendered = ctx.renderThread('/threads/garden');

  const start = await rendered.findCallButton();

  await ctx.user.click(start);

  const again = await rendered.findByRole('button', { name: 'Try again' });

  ctx.microphone.setPermission('granted');

  await ctx.user.click(again);

  const hangUp = await rendered.findByRole('button', { name: 'Hang up' });

  await waitFor(() => {
    expect(ctx.readInputs('calls.start')).toStrictEqual([
      { tabID: expect.toBeString(), threadID: 'garden', agentID: 'agent-fern' },
    ]);
  });

  expect(hangUp).toBeEnabled();
});

test('it says why a call did not start, and closes the notice', async () => {
  const ctx = setupTest();

  ctx.stub.updateResult('calls.start', {
    kind: 'refused',
    actionID: 'action-1',
    refusal: { kind: 'call-running' },
  });

  const rendered = ctx.renderThread('/threads/garden');

  const start = await rendered.findCallButton();

  await ctx.user.click(start);

  const alert = await rendered.findByRole('alert');

  const text = alert.textContent;

  await ctx.user.click(rendered.getByRole('button', { name: 'Close' }));
  await rendered.findCallButton();

  expect(text).toBe('A call is already running.');
});

test('it declines a ring, and opens no microphone', async () => {
  const ctx = setupTest();

  ctx.stub.updateValue(
    'calls.read',
    buildMockCallsRead({
      call: {
        callID: 'call-7',
        threadID: 'calls/call-7',
        parentThreadID: 'garden',
        agentID: 'agent-fern',
        state: 'ringing',
        isHere: false,
        startedAtMs: null,
        ringEndsAtMs: 50_000,
      },
    }),
  );

  const rendered = ctx.renderThread('/threads/garden?ring=call-7');

  const decline = await rendered.findByRole('button', { name: 'Decline' });

  await ctx.user.click(decline);
  await rendered.findByText('You declined the call.');

  expect({
    declined: ctx.readInputs('calls.decline'),
    asked: ctx.microphone.readRequests(),
  }).toStrictEqual({ declined: [{ callID: 'call-7' }], asked: [] });
});

test.each([
  {
    title: 'that another device answered',
    state: 'live',
    isHere: false,
    text: 'Another device answered this call.',
    answers: 0,
  },
  {
    title: 'that this browser answered and could not connect',
    state: 'connecting',
    isHere: true,
    text: 'The call did not connect. Answer again to connect it.',
    answers: 1,
  },
] as const)('it shows a ring $title', async (row) => {
  const ctx = setupTest();

  ctx.stub.updateValue(
    'calls.read',
    buildMockCallsRead({
      call: {
        callID: 'call-7',
        threadID: 'calls/call-7',
        parentThreadID: 'garden',
        agentID: 'agent-fern',
        state: row.state,
        isHere: row.isHere,
        startedAtMs: null,
        ringEndsAtMs: null,
      },
    }),
  );

  const rendered = ctx.renderThread('/threads/garden?ring=call-7');

  await rendered.findByText(row.text);

  expect(rendered.queryAllByRole('button', { name: 'Answer' })).toHaveLength(row.answers);
});

test('it hangs up a ring that this browser answered and could not connect, when you decline it', async () => {
  const ctx = setupTest();

  ctx.stub.updateValue(
    'calls.read',
    buildMockCallsRead({
      call: {
        callID: 'call-7',
        threadID: 'calls/call-7',
        parentThreadID: 'garden',
        agentID: 'agent-fern',
        state: 'connecting',
        isHere: true,
        startedAtMs: null,
        ringEndsAtMs: null,
      },
    }),
  );

  const rendered = ctx.renderThread('/threads/garden?ring=call-7');

  const decline = await rendered.findByRole('button', { name: 'Decline' });

  await ctx.user.click(decline);
  await rendered.findByText('You hung up.');

  expect([ctx.readInputs('calls.hang-up'), ctx.readInputs('calls.decline')]).toStrictEqual([
    [{ callID: 'call-7' }],
    [],
  ]);
});

test('it stops ringing here once another device declines the call', async () => {
  const ctx = setupTest();

  ctx.stub.updateValue(
    'calls.read',
    buildMockCallsRead({
      call: {
        callID: 'call-7',
        threadID: 'calls/call-7',
        parentThreadID: 'garden',
        agentID: 'agent-fern',
        state: 'ringing',
        isHere: false,
        startedAtMs: null,
        ringEndsAtMs: 50_000,
      },
    }),
  );

  const rendered = ctx.renderThread('/threads/garden?ring=call-7');

  await rendered.findByText('Fern is calling you.');

  ctx.stub.updateValue('calls.read', buildMockCallsRead());

  // The page reads again as you come back to it.
  act(() => {
    globalThis.dispatchEvent(new Event('visibilitychange'));
  });

  await rendered.findByRole('button', { name: 'Close' });

  expect(rendered.queryByRole('button', { name: 'Answer' })).toBeNull();
});

test('it times the call by the clock while it goes on', async () => {
  const ctx = setupTest();
  const rendered = ctx.renderThread('/threads/garden');

  const start = await rendered.findCallButton();

  await ctx.user.click(start);

  await waitFor(() => {
    expect(ctx.sockets.opened).toHaveLength(1);
  });

  act(() => {
    ctx.sockets.opened[0]?.accept({ callID: 'call-1' });
    ctx.sockets.opened[0]?.push('ready');
  });

  act(() => {
    ctx.timer.advance(65_000);
  });

  const time = await rendered.findByRole('timer', { name: 'Call time' });

  expect(time.textContent).toBe('1:05');
});

test('it says how a ring that is over ended, and offers a call instead', async () => {
  const ctx = setupTest();

  ctx.stub.updateValue(
    'calls.read',
    buildMockCallsRead({
      asked: {
        state: 'ended',
        endedBy: 'missed',
        isHere: false,
        wasLive: false,
        summaryReason: null,
        connectionID: null,
        threadID: 'calls/call-7',
        parentThreadID: 'garden',
        agentID: 'agent-fern',
      },
    }),
  );

  const rendered = ctx.renderThread('/threads/garden?ring=call-7');

  await rendered.findByText('The call went unanswered.');

  const answers = rendered.queryAllByRole('button', { name: 'Answer' }).length;

  await ctx.user.click(rendered.getByRole('button', { name: 'Close' }));
  await rendered.findCallButton();

  expect({ answers, asked: ctx.readInputs('calls.read')[0] }).toStrictEqual({
    answers: 0,
    asked: { callID: 'call-7' },
  });
});

test('it answers the ring when you press Try again after you allow the microphone', async () => {
  const ctx = setupTest();

  ctx.microphone.setPermission('denied');

  ctx.stub.updateValue(
    'calls.read',
    buildMockCallsRead({
      call: {
        callID: 'call-7',
        threadID: 'calls/call-7',
        parentThreadID: 'garden',
        agentID: 'agent-fern',
        state: 'ringing',
        isHere: false,
        startedAtMs: null,
        ringEndsAtMs: 50_000,
      },
    }),
  );

  const rendered = ctx.renderThread('/threads/garden?ring=call-7');

  const answer = await rendered.findByRole('button', { name: 'Answer' });

  await ctx.user.click(answer);

  const again = await rendered.findByRole('button', { name: 'Try again' });

  ctx.microphone.setPermission('granted');

  await ctx.user.click(again);

  await waitFor(() => {
    expect(ctx.readInputs('calls.answer')).toStrictEqual([
      { callID: 'call-7', tabID: expect.toBeString() },
    ]);
  });
});

test('it shows Answer again after a blocked microphone, while the call still rings', async () => {
  const ctx = setupTest();

  ctx.microphone.setPermission('denied');

  ctx.stub.updateValue(
    'calls.read',
    buildMockCallsRead({
      call: {
        callID: 'call-7',
        threadID: 'calls/call-7',
        parentThreadID: 'garden',
        agentID: 'agent-fern',
        state: 'ringing',
        isHere: false,
        startedAtMs: null,
        ringEndsAtMs: 50_000,
      },
    }),
  );

  const rendered = ctx.renderThread('/threads/garden?ring=call-7');

  const answer = await rendered.findByRole('button', { name: 'Answer' });

  await ctx.user.click(answer);

  const close = await rendered.findByRole('button', { name: 'Close' });

  await ctx.user.click(close);
  await rendered.findByRole('button', { name: 'Answer' });

  expect(ctx.readInputs('calls.answer')).toStrictEqual([]);
});

test('it says that another tab carries the call, and hangs up from here', async () => {
  const ctx = setupTest();

  ctx.stub.updateValue(
    'calls.read',
    buildMockCallsRead({
      call: {
        callID: 'call-3',
        threadID: 'calls/call-3',
        parentThreadID: 'garden',
        agentID: 'agent-fern',
        state: 'live',
        isHere: true,
        startedAtMs: 4000,
        ringEndsAtMs: null,
      },
    }),
  );

  const rendered = ctx.renderThread('/threads/garden');

  await rendered.findByText('The call is in another tab of this browser.');
  await ctx.user.click(rendered.getByRole('button', { name: 'Hang up' }));

  await waitFor(() => {
    expect(ctx.readInputs('calls.hang-up')).toStrictEqual([{ callID: 'call-3' }]);
  });
});

test('it offers a call of your own once you have read that your answer came too late', async () => {
  const ctx = setupTest();

  ctx.stub.updateValue(
    'calls.read',
    buildMockCallsRead({
      call: {
        callID: 'call-7',
        threadID: 'calls/call-7',
        parentThreadID: 'garden',
        agentID: 'agent-fern',
        state: 'ringing',
        isHere: false,
        startedAtMs: null,
        ringEndsAtMs: 50_000,
      },
    }),
  );

  ctx.stub.updateResult('calls.answer', {
    kind: 'refused',
    actionID: 'action-1',
    refusal: { kind: 'ring-over' },
  });

  const rendered = ctx.renderThread('/threads/garden?ring=call-7');

  const answer = await rendered.findByRole('button', { name: 'Answer' });

  await ctx.user.click(answer);

  await rendered.findByText(
    'This call is no longer ringing. Another device answered it, or it ended.',
  );

  const again = rendered.queryByRole('button', { name: 'Try again' });

  await ctx.user.click(rendered.getByRole('button', { name: 'Close' }));

  const start = await rendered.findCallButton();

  expect(start).toBeInTheDocument();
  expect(again).toBeNull();
  expect(rendered.queryByRole('button', { name: 'Answer' })).toBeNull();
});

test('it tells a screen reader whether the microphone is muted', async () => {
  const ctx = setupTest();
  const rendered = ctx.renderThread('/threads/garden');

  const start = await rendered.findCallButton();

  await ctx.user.click(start);

  const mute = await rendered.findByRole('button', { name: 'Mute', pressed: false });

  await ctx.user.click(mute);

  expect(rendered.getByRole('button', { name: 'Unmute', pressed: true })).toBeInTheDocument();
});

test('it hangs up on another press after it said that a hang-up did not finish', async () => {
  const ctx = setupTest();
  const rendered = ctx.renderThread('/threads/garden');

  const start = await rendered.findCallButton();

  await ctx.user.click(start);
  await rendered.findByRole('button', { name: 'Mute' });

  ctx.stub.updateResult('calls.hang-up', { kind: 'invalid', issues: [] });

  await ctx.user.click(rendered.getByRole('button', { name: 'Hang up' }));
  await rendered.findByText('The hang up did not finish. Try again.');

  ctx.stub.updateValue('calls.hang-up', { endedBy: 'you' });

  await ctx.user.click(rendered.getByRole('button', { name: 'Hang up' }));

  const ended = await rendered.findByText('You hung up.');

  expect(ended).toBeInTheDocument();
});

test('it says that your calls did not load, and loads them again', async () => {
  const ctx = setupTest();

  ctx.stub.updateResult('calls.read', { kind: 'invalid', issues: [] });

  const rendered = ctx.renderThread('/threads/garden');

  const button = await rendered.findCallButton();

  await ctx.user.click(button);

  const again = rendered.getByRole('button', { name: 'Try again' });
  const text = rendered.getByRole('alert').textContent;

  ctx.stub.updateValue('calls.read', buildMockCallsRead());

  await ctx.user.click(again);

  await waitFor(() => {
    expect(rendered.queryByRole('alert')).toBeNull();
  });

  expect(text).toStartWith('Your calls did not load.');
});

test('it starts a call of the thread with its only agent', async () => {
  const ctx = setupTest();
  const rendered = ctx.renderThread('/threads/garden');

  const button = await rendered.findCallButton();

  await ctx.user.click(button);

  await waitFor(() => {
    expect(ctx.readInputs('calls.start')).toStrictEqual([
      { tabID: expect.toBeString(), threadID: 'garden', agentID: 'agent-fern' },
    ]);
  });
});

test('it starts a call with no price set', async () => {
  const ctx = setupTest();

  ctx.stub.updateValue('calls.read', buildMockCallsRead({ settings: { dollarsPerMinute: null } }));

  const rendered = ctx.renderThread('/threads/garden');

  const start = await rendered.findCallButton();

  await ctx.user.click(start);

  await waitFor(() => {
    expect(ctx.readInputs('calls.start')).toHaveLength(1);
  });
});

test('it asks who to call by name when several agents are in the thread', async () => {
  const ctx = setupTest();

  const rendered = ctx.renderThread('/threads/garden', [
    { agentID: 'agent-fern', name: 'Fern' },
    { agentID: 'agent-moss', name: 'Moss' },
  ]);

  const button = await rendered.findCallButton();

  await ctx.user.click(button);

  const before = ctx.readInputs('calls.start');

  await ctx.user.click(rendered.getByRole('button', { name: 'Call Moss' }));

  await waitFor(() => {
    expect(ctx.readInputs('calls.start')).toStrictEqual([
      { tabID: expect.toBeString(), threadID: 'garden', agentID: 'agent-moss' },
    ]);
  });

  expect(before).toStrictEqual([]);
});

test('it explains the missing permission on a connected speech account', async () => {
  const ctx = setupTest();

  ctx.stub.updateValue(
    'calls.read',
    buildMockCallsRead({
      isConnected: false,
      unavailable: { kind: 'disallowed', message: 'Allow live speech for this account.' },
    }),
  );

  const rendered = ctx.renderThread('/threads/garden');

  const button = await rendered.findCallButton();

  await ctx.user.click(button);

  expect(rendered.getByText(/Allow live speech for this account/u)).toBeVisible();
  expect(rendered.getByRole('link', { name: 'Call settings' })).toBeVisible();
  expect(ctx.readInputs('calls.start')).toStrictEqual([]);
});

test('it closes the note under Call on Escape, with the focus on Call', async () => {
  const ctx = setupTest();

  ctx.stub.updateValue('calls.read', buildMockCallsRead({ isConnected: false }));

  const rendered = ctx.renderThread('/threads/garden');

  const button = await rendered.findCallButton();

  await ctx.user.click(button);
  await ctx.user.tab();

  const link = rendered.getByRole('link', { name: 'Call settings' });
  const hadFocus = link === document.activeElement;

  await ctx.user.keyboard('{Escape}');

  expect(hadFocus).toBe(true);
  expect(rendered.queryByRole('link', { name: 'Call settings' })).toBeNull();
  expect(button).toHaveFocus();
});

test('it sends an unconnected caller to Call settings, and offers no call', async () => {
  const ctx = setupTest();

  ctx.stub.updateValue('calls.read', buildMockCallsRead({ isConnected: false }));

  const rendered = ctx.renderThread('/threads/garden');

  const button = await rendered.findCallButton();

  await ctx.user.click(button);

  const link = rendered.getByRole('link', { name: 'Call settings' });

  expect({
    to: link.getAttribute('href'),
    started: ctx.readInputs('calls.start'),
    keyFields: rendered.queryAllByLabelText('Key').length,
  }).toStrictEqual({ to: '/call-settings', started: [], keyFields: 0 });
});

test('it offers no call while one runs for another thread, and links to that thread', async () => {
  const ctx = setupTest();

  ctx.stub.updateValue(
    'calls.read',
    buildMockCallsRead({
      call: {
        callID: 'call-7',
        threadID: 'calls/call-7',
        parentThreadID: 'kitchen',
        agentID: 'agent-fern',
        state: 'ringing',
        isHere: false,
        startedAtMs: null,
        ringEndsAtMs: 50_000,
      },
    }),
  );

  const rendered = ctx.renderThread('/threads/garden');

  const button = await rendered.findCallButton();

  await ctx.user.click(button);

  const link = rendered.getByRole('link', { name: 'Go to that call' });

  expect({
    to: link.getAttribute('href'),
    started: ctx.readInputs('calls.start'),
    answers: rendered.queryAllByRole('button', { name: 'Answer' }).length,
  }).toStrictEqual({ to: '/threads/kitchen', started: [], answers: 0 });
});

test('it shows a ring of the thread that no notice led to, and answers it', async () => {
  const ctx = setupTest();

  ctx.stub.updateValue(
    'calls.read',
    buildMockCallsRead({
      call: {
        callID: 'call-7',
        threadID: 'calls/call-7',
        parentThreadID: 'garden',
        agentID: 'agent-fern',
        state: 'ringing',
        isHere: false,
        startedAtMs: null,
        ringEndsAtMs: 50_000,
      },
    }),
  );

  const rendered = ctx.renderThread('/threads/garden');

  const button = await rendered.findByRole('button', { name: 'Answer' });

  await ctx.user.click(button);
  await rendered.findByRole('button', { name: 'Hang up' });

  expect({
    answered: ctx.sockets.opened[0]?.input,
    started: ctx.readInputs('calls.start'),
  }).toStrictEqual({
    answered: { callID: 'call-7', tabID: expect.toBeString() },
    started: [],
  });
});

test.each([
  { title: 'a newer ring', state: 'ringing', isHere: false, button: 'Answer' },
  { title: 'a call that another device carries', state: 'live', isHere: false, button: 'Hang up' },
] as const)('it shows $title in place of the old ring that a notice led to', async (row) => {
  const ctx = setupTest();

  ctx.stub.updateValue(
    'calls.read',
    buildMockCallsRead({
      call: {
        callID: 'call-8',
        threadID: 'calls/call-8',
        parentThreadID: 'garden',
        agentID: 'agent-fern',
        state: row.state,
        isHere: row.isHere,
        startedAtMs: null,
        ringEndsAtMs: 50_000,
      },
      asked: {
        state: 'ended',
        endedBy: 'missed',
        isHere: false,
        wasLive: false,
        summaryReason: null,
        connectionID: null,
        threadID: 'calls/call-7',
        parentThreadID: 'garden',
        agentID: 'agent-fern',
      },
    }),
  );

  const rendered = ctx.renderThread('/threads/garden?ring=call-7');

  const button = await rendered.findByRole('button', { name: row.button });

  expect(button).toBeInTheDocument();
});

test('it says that you declined a newer ring, and never goes back to the old one that a notice led to', async () => {
  const ctx = setupTest();

  const missed = {
    state: 'ended',
    endedBy: 'missed',
    isHere: false,
    wasLive: false,
    summaryReason: null,
    connectionID: null,
    threadID: 'calls/call-7',
    parentThreadID: 'garden',
    agentID: 'agent-fern',
  } as const;

  ctx.stub.updateValue(
    'calls.read',
    buildMockCallsRead({
      call: {
        callID: 'call-8',
        threadID: 'calls/call-8',
        parentThreadID: 'garden',
        agentID: 'agent-fern',
        state: 'ringing',
        isHere: false,
        startedAtMs: null,
        ringEndsAtMs: 50_000,
      },
      asked: missed,
    }),
  );

  const rendered = ctx.renderThread('/threads/garden?ring=call-7');

  const decline = await rendered.findByRole('button', { name: 'Decline' });

  ctx.stub.updateValue('calls.read', buildMockCallsRead({ asked: missed }));

  await ctx.user.click(decline);

  const outcome = await rendered.findByRole('region', { name: 'Ring over' });

  await waitFor(() => {
    expect(outcome).toHaveTextContent('You declined the call.');
  });

  await ctx.user.click(rendered.getByRole('button', { name: 'Close' }));

  const start = await rendered.findCallButton();

  expect({
    canCall: !start.hasAttribute('disabled'),
    old: rendered.queryAllByText('The call went unanswered.').length,
  }).toStrictEqual({ canCall: true, old: 0 });
});

test('it names the caller and shows how long you have to answer in a shared thread', async () => {
  const ctx = setupTest();

  ctx.stub.updateValue(
    'calls.read',
    buildMockCallsRead({
      call: {
        callID: 'call-7',
        threadID: 'calls/call-7',
        parentThreadID: 'garden',
        agentID: 'agent-moss',
        state: 'ringing',
        isHere: false,
        startedAtMs: null,
        ringEndsAtMs: 50_000,
      },
    }),
  );

  const rendered = ctx.renderThread('/threads/garden', [
    { agentID: 'agent-fern', name: 'Fern' },
    { agentID: 'agent-moss', name: 'Moss' },
  ]);

  const incoming = await rendered.findByRole('region', { name: 'Incoming call' });

  act(() => {
    ctx.timer.advance(2000);
  });

  expect(incoming).toHaveTextContent('Moss is calling you.');
  expect(within(incoming).getByRole('timer', { name: 'Time to answer' })).toHaveTextContent('0:43');
});

test('it keeps a log marker on the call without leaving a diagnostics panel open', async () => {
  const ctx = setupTest();
  const rendered = ctx.renderThread('/threads/garden');

  const start = await rendered.findCallButton();

  await ctx.user.click(start);

  await waitFor(() => {
    expect(ctx.sockets.opened).toHaveLength(1);
  });

  act(() => {
    ctx.sockets.opened[0]?.accept({ callID: 'call-1' });
    ctx.sockets.opened[0]?.push('ready');
  });

  const diagnostics = rendered.getByRole('button', { name: 'Call log actions' });

  await ctx.user.click(diagnostics);
  await ctx.user.click(rendered.getByRole('menuitem', { name: 'Mark interruption' }));

  expect(diagnostics).toHaveAttribute('aria-expanded', 'false');
  expect(diagnostics).toHaveFocus();
  expect(rendered.getByText('1 interruption marked')).toBeInTheDocument();
  expect(rendered.getByRole('button', { name: 'Save call log' })).toBeEnabled();
});
