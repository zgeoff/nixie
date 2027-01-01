import { expect, test } from 'bun:test';
import {
  RouterProvider,
  createMemoryHistory,
  createRootRoute,
  createRouter,
} from '@tanstack/react-router';
import { act, waitFor, within } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { MicrophoneContext } from '../../system/microphone/microphone-context.ts';
import { buildStubMicrophone } from '../../system/test-utils/build-stub-microphone.ts';
import { buildStubNixie } from '../../system/test-utils/build-stub-nixie.ts';
import { buildStubSockets } from '../../system/test-utils/build-stub-sockets.ts';
import { buildStubTimer } from '../../system/test-utils/build-stub-timer.ts';
import { renderWithRouter } from '../../system/test-utils/render-with-router.tsx';
import { render } from '../../system/test-utils/render.tsx';
import { CallBrowserContext } from './call-browser-context.ts';
import { callsModule } from './calls-module.tsx';
import { CallSettingsPage, CallsPage } from './calls-page.tsx';
import { buildMockCallsRead } from './test-utils/build-mock-calls-read.ts';
import { buildStubCallBrowser } from './test-utils/build-stub-call-browser.ts';

function setupTest() {
  const stub = buildStubNixie({
    'calls.read': buildMockCallsRead(),
    'calls.start': { callID: 'call-1', threadID: 'calls/call-1' },
    'calls.answer': { callID: 'call-7', threadID: 'calls/call-7' },
    'calls.hang-up': { endedBy: 'you' },
    'calls.decline': { endedBy: 'declined' },
    'calls.change': buildMockCallsRead().settings,
    'calls.connect': null,
    'calls.disconnect': true,
    'threads.read': { entries: [], next: null },
  });

  const timer = buildStubTimer();
  const sockets = buildStubSockets<'calls.listen'>();
  const sound = buildStubCallBrowser();
  const microphone = buildStubMicrophone({ permission: 'granted', answer: 'allow' });

  return {
    stub,
    timer,
    sockets,
    sound,
    microphone,
    nixie: {
      ...stub.nixie,
      now: () => 5000 + timer.now(),
      startTimer: timer.startTimer,
      startLastingTimer: timer.startTimer,
      openSocket: sockets.openSocket,
    },
    user: userEvent.setup(),
    readInputs: (operation: string) =>
      stub.calls.filter((call) => call.operation === operation).map((call) => call.input),
  };
}

test('it links an unconnected caller to the speech service and back', async () => {
  const ctx = setupTest();

  ctx.stub.updateValue('calls.read', buildMockCallsRead({ isConnected: false }));

  const root = createRootRoute();

  const router = createRouter({
    history: createMemoryHistory({ initialEntries: ['/calls'] }),
    routeTree: root.addChildren(callsModule.routes?.(root) ?? []),
  });

  const view = render(<RouterProvider router={router} />, { nixie: ctx.nixie });

  await view.findByText(/Connect Lark Voice/u);

  expect(view.queryByLabelText('Key')).toBeNull();

  await ctx.user.click(view.getByRole('link', { name: 'Call settings' }));
  await view.findByLabelText('Key');

  expect(router.state.location.pathname).toBe('/call-settings');

  await ctx.user.click(view.getByRole('link', { name: 'Calls' }));
  await view.findByRole('heading', { name: 'Calls' });

  expect(router.state.location.pathname).toBe('/calls');
});

test('it shows the call price and voice without showing setup controls', async () => {
  const ctx = setupTest();
  const view = renderWithRouter(<CallsPage ring={null} />, { nixie: ctx.nixie });

  await view.findByText('Next call · wren · speaker-1 · $0.25 a minute');

  expect(view.queryByLabelText('Key')).toBeNull();
  expect(view.queryByRole('combobox', { name: 'Voice' })).toBeNull();
});

test('it starts a call, shows its state and time, and hangs up', async () => {
  const ctx = setupTest();

  const rendered = renderWithRouter(
    <MicrophoneContext value={ctx.microphone.microphone}>
      <CallBrowserContext value={ctx.sound.browser}>
        <CallsPage ring={null} />
      </CallBrowserContext>
    </MicrophoneContext>,
    { nixie: ctx.nixie },
  );

  const start = await rendered.findByRole('button', { name: 'Start a call' });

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
  const saves = rendered.queryAllByText('Save call log').length;

  await ctx.user.click(rendered.getByRole('button', { name: 'Hang up' }));

  const ended = await rendered.findByText('You hung up.');

  expect({
    time,
    saves,
    ended: ended.textContent,
    again: rendered.queryAllByRole('button', { name: 'Start another call' }).length,
    hangUps: ctx.readInputs('calls.hang-up'),
  }).toStrictEqual({
    time: '0:00',
    saves: 1,
    ended: 'You hung up.',
    again: 1,
    hangUps: [{ callID: 'call-1' }],
  });
});

test('it keeps the words of a call closed until you ask for them, and lists what was said, oldest first', async () => {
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

  const rendered = renderWithRouter(
    <MicrophoneContext value={ctx.microphone.microphone}>
      <CallBrowserContext value={ctx.sound.browser}>
        <CallsPage ring={null} />
      </CallBrowserContext>
    </MicrophoneContext>,
    { nixie: ctx.nixie },
  );

  const start = await rendered.findByRole('button', { name: 'Start a call' });

  await ctx.user.click(start);

  const show = await rendered.findByRole('button', { name: 'Show the words' });

  const readsBefore = ctx.readInputs('threads.read');

  await ctx.user.click(show);
  await rendered.findByText('Friday at nine.');

  const words = rendered.getByRole('region', { name: 'Words of the call' });

  expect({
    readsBefore,
    count: within(words).getAllByRole('listitem').length,
    lines: words.textContent?.match(/When is the plumber\?|Friday at nine\./gu),
    reads: ctx.readInputs('threads.read'),
  }).toStrictEqual({
    readsBefore: [],
    count: 2,
    lines: ['When is the plumber?', 'Friday at nine.'],
    reads: [{ threadID: 'calls/call-1', limit: 50, newestFirst: true }],
  });
});

test('it says why a call did not start, and offers another try', async () => {
  const ctx = setupTest();

  ctx.stub.updateResult('calls.start', {
    kind: 'refused',
    actionID: 'action-1',
    refusal: { kind: 'call-running' },
  });

  const rendered = renderWithRouter(
    <MicrophoneContext value={ctx.microphone.microphone}>
      <CallBrowserContext value={ctx.sound.browser}>
        <CallsPage ring={null} />
      </CallBrowserContext>
    </MicrophoneContext>,
    { nixie: ctx.nixie },
  );

  const start = await rendered.findByRole('button', { name: 'Start a call' });

  await ctx.user.click(start);

  const alert = await rendered.findByRole('alert');

  const text = alert.textContent;

  await ctx.user.click(rendered.getByRole('button', { name: 'Try again' }));
  await rendered.findByRole('button', { name: 'Start a call' });

  expect(text).toBe('A call is already running.');
});

test('it answers a ring after following its link to settings and back', async () => {
  const ctx = setupTest();

  ctx.stub.updateValue(
    'calls.read',
    buildMockCallsRead({
      call: {
        callID: 'call-7',
        threadID: 'calls/call-7',
        state: 'ringing',
        isHere: false,
        startedAtMs: null,
        ringEndsAtMs: 50_000,
      },
    }),
  );

  const root = createRootRoute();

  const router = createRouter({
    history: createMemoryHistory({ initialEntries: ['/calls?ring=call-7'] }),
    routeTree: root.addChildren(callsModule.routes?.(root) ?? []),
  });

  const rendered = render(
    <MicrophoneContext value={ctx.microphone.microphone}>
      <CallBrowserContext value={ctx.sound.browser}>
        <RouterProvider router={router} />
      </CallBrowserContext>
    </MicrophoneContext>,
    { nixie: ctx.nixie },
  );

  await rendered.findByText('nixie is calling you.');
  await ctx.user.click(rendered.getByRole('link', { name: 'Call settings' }));

  const back = await rendered.findByRole('link', { name: 'Calls' });

  await ctx.user.click(back);
  await rendered.findByRole('heading', { name: 'Calls' });

  expect(router.state.location.search).toStrictEqual({ ring: 'call-7' });

  const starts = rendered.queryAllByRole('button', { name: 'Start a call' }).length;

  await ctx.user.click(rendered.getByRole('button', { name: 'Answer' }));
  await rendered.findByRole('button', { name: 'Hang up' });

  expect({
    starts,
    answered: ctx.sockets.opened[0]?.input,
    started: ctx.readInputs('calls.start'),
  }).toStrictEqual({
    starts: 0,
    answered: { callID: 'call-7', tabID: expect.toBeString() },
    started: [],
  });
});

test('it declines a ring, and opens no microphone', async () => {
  const ctx = setupTest();

  ctx.stub.updateValue(
    'calls.read',
    buildMockCallsRead({
      call: {
        callID: 'call-7',
        threadID: 'calls/call-7',
        state: 'ringing',
        isHere: false,
        startedAtMs: null,
        ringEndsAtMs: 50_000,
      },
    }),
  );

  const rendered = renderWithRouter(
    <MicrophoneContext value={ctx.microphone.microphone}>
      <CallBrowserContext value={ctx.sound.browser}>
        <CallsPage ring="call-7" />
      </CallBrowserContext>
    </MicrophoneContext>,
    { nixie: ctx.nixie },
  );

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
        state: row.state,
        isHere: row.isHere,
        startedAtMs: null,
        ringEndsAtMs: null,
      },
    }),
  );

  const rendered = renderWithRouter(
    <MicrophoneContext value={ctx.microphone.microphone}>
      <CallBrowserContext value={ctx.sound.browser}>
        <CallsPage ring="call-7" />
      </CallBrowserContext>
    </MicrophoneContext>,
    { nixie: ctx.nixie },
  );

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
        state: 'connecting',
        isHere: true,
        startedAtMs: null,
        ringEndsAtMs: null,
      },
    }),
  );

  const rendered = renderWithRouter(
    <MicrophoneContext value={ctx.microphone.microphone}>
      <CallBrowserContext value={ctx.sound.browser}>
        <CallsPage ring="call-7" />
      </CallBrowserContext>
    </MicrophoneContext>,
    { nixie: ctx.nixie },
  );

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
        state: 'ringing',
        isHere: false,
        startedAtMs: null,
        ringEndsAtMs: 50_000,
      },
    }),
  );

  const rendered = renderWithRouter(
    <MicrophoneContext value={ctx.microphone.microphone}>
      <CallBrowserContext value={ctx.sound.browser}>
        <CallsPage ring="call-7" />
      </CallBrowserContext>
    </MicrophoneContext>,
    { nixie: ctx.nixie },
  );

  await rendered.findByText('nixie is calling you.');

  ctx.stub.updateValue('calls.read', buildMockCallsRead());

  // The page reads again as you come back to it.
  act(() => {
    globalThis.dispatchEvent(new Event('visibilitychange'));
  });

  await rendered.findByRole('button', { name: 'Start a call instead' });

  expect(rendered.queryByRole('button', { name: 'Answer' })).toBeNull();
});

test('it times the call by the clock while it goes on', async () => {
  const ctx = setupTest();

  const rendered = renderWithRouter(
    <MicrophoneContext value={ctx.microphone.microphone}>
      <CallBrowserContext value={ctx.sound.browser}>
        <CallsPage ring={null} />
      </CallBrowserContext>
    </MicrophoneContext>,
    { nixie: ctx.nixie },
  );

  const start = await rendered.findByRole('button', { name: 'Start a call' });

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
      asked: { state: 'ended', endedBy: 'missed', isHere: false, wasLive: false },
    }),
  );

  const rendered = renderWithRouter(
    <MicrophoneContext value={ctx.microphone.microphone}>
      <CallBrowserContext value={ctx.sound.browser}>
        <CallsPage ring="call-7" />
      </CallBrowserContext>
    </MicrophoneContext>,
    { nixie: ctx.nixie },
  );

  await rendered.findByText('The call went unanswered.');

  const answers = rendered.queryAllByRole('button', { name: 'Answer' }).length;

  await ctx.user.click(rendered.getByRole('button', { name: 'Start a call instead' }));
  await rendered.findByRole('button', { name: 'Start a call' });

  expect({ answers, asked: ctx.readInputs('calls.read')[0] }).toStrictEqual({
    answers: 0,
    asked: { callID: 'call-7' },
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
        state: 'ringing',
        isHere: false,
        startedAtMs: null,
        ringEndsAtMs: 50_000,
      },
    }),
  );

  const rendered = renderWithRouter(
    <MicrophoneContext value={ctx.microphone.microphone}>
      <CallBrowserContext value={ctx.sound.browser}>
        <CallsPage ring="call-7" />
      </CallBrowserContext>
    </MicrophoneContext>,
    { nixie: ctx.nixie },
  );

  const answer = await rendered.findByRole('button', { name: 'Answer' });

  await ctx.user.click(answer);

  const again = await rendered.findByRole('button', { name: 'Try again' });

  await ctx.user.click(again);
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
        state: 'live',
        isHere: true,
        startedAtMs: 4000,
        ringEndsAtMs: null,
      },
    }),
  );

  const rendered = renderWithRouter(
    <MicrophoneContext value={ctx.microphone.microphone}>
      <CallBrowserContext value={ctx.sound.browser}>
        <CallsPage ring={null} />
      </CallBrowserContext>
    </MicrophoneContext>,
    { nixie: ctx.nixie },
  );

  await rendered.findByText('The call is in another tab of this browser.');
  await ctx.user.click(rendered.getByRole('button', { name: 'Hang up' }));

  await waitFor(() => {
    expect(ctx.readInputs('calls.hang-up')).toStrictEqual([{ callID: 'call-3' }]);
  });
});

test('it turns do not disturb on', async () => {
  const ctx = setupTest();

  const rendered = renderWithRouter(
    <MicrophoneContext value={ctx.microphone.microphone}>
      <CallBrowserContext value={ctx.sound.browser}>
        <CallsPage ring={null} />
      </CallBrowserContext>
    </MicrophoneContext>,
    { nixie: ctx.nixie },
  );

  const toggle = await rendered.findByRole('checkbox', { name: 'Do not disturb' });

  ctx.stub.updateValue('calls.read', buildMockCallsRead({ settings: { doNotDisturb: true } }));

  await ctx.user.click(toggle);
  await rendered.findByRole('checkbox', { name: 'Do not disturb', checked: true });

  expect(ctx.readInputs('calls.change')).toStrictEqual([{ doNotDisturb: true }]);
});

test('it keeps a setting that you have not saved when another device turns do not disturb on', async () => {
  const ctx = setupTest();
  const rendered = renderWithRouter(<CallSettingsPage />, { nixie: ctx.nixie });

  const voice = await rendered.findByRole('combobox', { name: 'Voice' });

  await ctx.user.selectOptions(voice, 'finch');

  ctx.stub.updateValue('calls.read', buildMockCallsRead({ settings: { doNotDisturb: true } }));
  globalThis.dispatchEvent(new Event('visibilitychange'));

  await waitFor(() => {
    expect(ctx.readInputs('calls.read')).toHaveLength(2);
  });

  expect(rendered.getByRole('combobox', { name: 'Voice' })).toHaveValue('finch');
});

test('it says that the cost is unknown with no price set, and lets you call', async () => {
  const ctx = setupTest();

  ctx.stub.updateValue('calls.read', buildMockCallsRead({ settings: { dollarsPerMinute: null } }));

  const rendered = renderWithRouter(
    <MicrophoneContext value={ctx.microphone.microphone}>
      <CallBrowserContext value={ctx.sound.browser}>
        <CallsPage ring={null} />
      </CallBrowserContext>
    </MicrophoneContext>,
    { nixie: ctx.nixie },
  );

  const start = await rendered.findByRole('button', { name: 'Start a call' });

  expect({
    canStart: !start.hasAttribute('disabled'),
    words: rendered.queryAllByText(/The cost of a call is unknown until you set one\./u).length,
  }).toStrictEqual({ canStart: true, words: 1 });
});

test('it saves only the setting that you changed', async () => {
  const ctx = setupTest();
  const rendered = renderWithRouter(<CallSettingsPage />, { nixie: ctx.nixie });

  const voice = await rendered.findByRole('combobox', { name: 'Voice' });

  await ctx.user.selectOptions(voice, 'finch');
  await ctx.user.click(rendered.getByRole('button', { name: 'Save' }));

  await waitFor(() => {
    expect(ctx.readInputs('calls.change')).toStrictEqual([{ voice: 'finch' }]);
  });
});

test('it shows the key field and says what goes to the speech service before you connect', async () => {
  const ctx = setupTest();

  ctx.stub.updateValue('calls.read', buildMockCallsRead({ isConnected: false }));

  const rendered = renderWithRouter(<CallSettingsPage />, { nixie: ctx.nixie });

  const key = await rendered.findByLabelText('Key');

  await ctx.user.type(key, 'spk-invented');

  const shown = {
    note: rendered.queryAllByText(
      'During a call, we send your voice, the agent’s persona and instructions, and tool results ' +
        'to Lark Voice, from Lark Labs, at https://speech.example. Each time the call connects or reconnects, we ' +
        'send recent chat. For an agent with memory, we also send Lark Labs the memory ' +
        'index: a short line for each of that agent’s memories and each system one (or the start of ' +
        'its text, if it has none), grouped by topic, with some left out when a topic is long or ' +
        'space runs short. For a short memory, that can be its whole text. When the assistant looks up a memory on the call, we send what it ' +
        'finds too.',
    ).length,
    buttons: rendered.getAllByRole('button').map((button) => button.textContent),
  };

  await ctx.user.click(rendered.getByRole('button', { name: 'Save the key' }));

  await waitFor(() => {
    expect(ctx.readInputs('calls.connect')).toStrictEqual([{ key: 'spk-invented' }]);
  });

  expect(shown).toStrictEqual({ note: 1, buttons: ['Save the key'] });
});

test('it offers a call of your own once you have read that your answer came too late', async () => {
  const ctx = setupTest();

  ctx.stub.updateValue(
    'calls.read',
    buildMockCallsRead({
      call: {
        callID: 'call-7',
        threadID: 'calls/call-7',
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

  const rendered = renderWithRouter(
    <MicrophoneContext value={ctx.microphone.microphone}>
      <CallBrowserContext value={ctx.sound.browser}>
        <CallsPage ring="call-7" />
      </CallBrowserContext>
    </MicrophoneContext>,
    { nixie: ctx.nixie },
  );

  const answer = await rendered.findByRole('button', { name: 'Answer' });

  await ctx.user.click(answer);

  await rendered.findByText(
    'This call is no longer ringing. Another device answered it, or it ended.',
  );

  await ctx.user.click(rendered.getByRole('button', { name: 'Try again' }));

  const start = await rendered.findByRole('button', { name: 'Start a call' });

  expect(start).toBeInTheDocument();
  expect(rendered.queryByRole('button', { name: 'Answer' })).toBeNull();
});

test('it tells a screen reader whether the microphone is muted', async () => {
  const ctx = setupTest();

  const rendered = renderWithRouter(
    <MicrophoneContext value={ctx.microphone.microphone}>
      <CallBrowserContext value={ctx.sound.browser}>
        <CallsPage ring={null} />
      </CallBrowserContext>
    </MicrophoneContext>,
    { nixie: ctx.nixie },
  );

  const start = await rendered.findByRole('button', { name: 'Start a call' });

  await ctx.user.click(start);

  const mute = await rendered.findByRole('button', { name: 'Mute', pressed: false });

  await ctx.user.click(mute);

  expect(rendered.getByRole('button', { name: 'Unmute', pressed: true })).toBeInTheDocument();
});

test('it hangs up on another press after it said that a hang-up did not finish', async () => {
  const ctx = setupTest();

  const rendered = renderWithRouter(
    <MicrophoneContext value={ctx.microphone.microphone}>
      <CallBrowserContext value={ctx.sound.browser}>
        <CallsPage ring={null} />
      </CallBrowserContext>
    </MicrophoneContext>,
    { nixie: ctx.nixie },
  );

  const start = await rendered.findByRole('button', { name: 'Start a call' });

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

  const rendered = renderWithRouter(
    <MicrophoneContext value={ctx.microphone.microphone}>
      <CallBrowserContext value={ctx.sound.browser}>
        <CallsPage ring={null} />
      </CallBrowserContext>
    </MicrophoneContext>,
    { nixie: ctx.nixie },
  );

  const again = await rendered.findByRole('button', { name: 'Load it again' });

  const text = rendered.getByRole('alert').textContent;

  ctx.stub.updateValue('calls.read', buildMockCallsRead());

  await ctx.user.click(again);
  await rendered.findByRole('button', { name: 'Start a call' });

  expect(text).toStartWith('Your calls did not load.');
});

test('it asks before it erases the key', async () => {
  const ctx = setupTest();
  const rendered = renderWithRouter(<CallSettingsPage />, { nixie: ctx.nixie });

  const disconnect = await rendered.findByRole('button', { name: 'Disconnect' });

  await ctx.user.click(disconnect);

  const before = ctx.readInputs('calls.disconnect');

  await ctx.user.click(rendered.getByRole('button', { name: 'Disconnect it' }));

  await waitFor(() => {
    expect(ctx.readInputs('calls.disconnect')).toStrictEqual([{}]);
  });

  expect(before).toStrictEqual([]);
});
