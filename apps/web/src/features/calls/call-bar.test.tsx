import { expect, test } from 'bun:test';
import { waitFor } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { MicrophoneContext } from '../../system/microphone/microphone-context.ts';
import { buildStubMicrophone } from '../../system/test-utils/build-stub-microphone.ts';
import { buildStubNixie } from '../../system/test-utils/build-stub-nixie.ts';
import { buildStubSockets } from '../../system/test-utils/build-stub-sockets.ts';
import { buildStubTimer } from '../../system/test-utils/build-stub-timer.ts';
import { renderWithRouter } from '../../system/test-utils/render-with-router.tsx';
import { render } from '../../system/test-utils/render.tsx';
import { CallBar } from './call-bar.tsx';
import { CallCover } from './call-cover.tsx';
import { callSessions } from './session/call-sessions.ts';
import { createCallSession } from './session/create-call-session.ts';
import { buildStubCallBrowser } from './test-utils/build-stub-call-browser.ts';

function setupTest() {
  const stub = buildStubNixie({
    'calls.start': { callID: 'call-1', threadID: 'calls/call-1', parentThreadID: 'garden' },
    'calls.hang-up': { endedBy: 'you' },
  });

  const timer = buildStubTimer();
  const sockets = buildStubSockets<'calls.listen'>();
  const sound = buildStubCallBrowser();
  const microphone = buildStubMicrophone({ permission: 'granted', answer: 'allow' }).microphone;

  const nixie = {
    ...stub.nixie,
    now: () => 5000 + timer.now(),
    startTimer: timer.startTimer,
    startLastingTimer: timer.startTimer,
    openSocket: sockets.openSocket,
  };

  const session = createCallSession({
    nixie,
    microphone,
    browser: sound.browser,
    tabID: 'tab-of-the-test',
  });

  callSessions.set(nixie.client, session);

  const modules = [
    {
      name: 'agents',
      useThreadAgents: () => ({
        agents: [{ agentID: 'agent-fern', name: 'Fern', state: 'active', isOriginal: true }],
        isError: false,
        refetch: () => {},
      }),
    },
    { name: 'threads', linkThread: (threadID: string) => `/threads/${threadID}` },
  ];

  return { sockets, sound, microphone, nixie, session, modules, user: userEvent.setup() };
}

test('#CallBar shows the call on every page but that of its thread, with the way back', async () => {
  const ctx = setupTest();

  await ctx.session.start({ threadID: 'garden', agentID: 'agent-fern' });

  const rendered = renderWithRouter(
    <MicrophoneContext value={ctx.microphone}>
      <CallBar />
    </MicrophoneContext>,
    { nixie: ctx.nixie, modules: ctx.modules },
  );

  const back = await rendered.findByRole('link', { name: 'Back to the call' });

  const region = rendered.getByRole('region', { name: 'Call in progress' });

  expect(region.firstElementChild).toBe(back);

  const name = rendered.getByText('Fern').textContent;
  const mutes = rendered.queryAllByRole('button', { name: 'Mute' }).length;

  await ctx.user.click(back);

  await waitFor(() => {
    expect(rendered.router.state.location.pathname).toBe('/threads/garden');
  });

  expect({
    name,
    mutes,
    barsAfter: rendered.queryAllByRole('region', { name: 'Call in progress' }).length,
    phase: ctx.session.readSnapshot().phase,
  }).toStrictEqual({ name: 'Fern', mutes: 1, barsAfter: 0, phase: 'connecting' });
});

test('#CallBar shows nothing without a call', async () => {
  const ctx = setupTest();

  const rendered = renderWithRouter(
    <>
      <CallBar />
      <p>a page</p>
    </>,
    { nixie: ctx.nixie, modules: ctx.modules },
  );

  await rendered.findByText('a page');

  expect(rendered.queryAllByRole('region')).toHaveLength(0);
});

test('#CallCover mutes and hangs up a live call of a locked browser', async () => {
  const ctx = setupTest();

  await ctx.session.start({ threadID: 'garden', agentID: 'agent-fern' });

  ctx.sockets.opened[0]?.accept({ callID: 'call-1' });
  ctx.sockets.opened[0]?.push('ready');
  const rendered = render(<CallCover />, { nixie: ctx.nixie });

  await ctx.user.click(rendered.getByRole('button', { name: 'Mute' }));

  const isMuted = ctx.sound.audios[0]?.isMuted();

  await ctx.user.click(rendered.getByRole('button', { name: 'Hang up' }));

  await waitFor(() => {
    expect(ctx.session.readSnapshot().phase).toBe('ended');
  });

  expect({ isMuted, left: rendered.queryAllByRole('button').length }).toStrictEqual({
    isMuted: true,
    left: 0,
  });
});

test('#CallCover shows nothing for a call that has not connected', async () => {
  const ctx = setupTest();

  await ctx.session.start({ threadID: 'garden', agentID: 'agent-fern' });

  const rendered = render(<CallCover />, { nixie: ctx.nixie });

  expect(rendered.queryAllByRole('button')).toHaveLength(0);
});

test('#CallCover keeps the controls private and available while reconnecting', async () => {
  const ctx = setupTest();

  await ctx.session.start({ threadID: 'garden', agentID: 'agent-fern' });

  ctx.sockets.opened[0]?.accept({ callID: 'call-1' });
  ctx.sockets.opened[0]?.push('ready');
  ctx.sockets.opened[0]?.push('reconnecting');
  const rendered = render(<CallCover />, { nixie: ctx.nixie, modules: ctx.modules });

  await ctx.user.click(rendered.getByRole('button', { name: 'Mute' }));

  expect(rendered.getByRole('status')).toHaveTextContent('Reconnecting Muted');
  expect(rendered.getByRole('button', { name: 'Hang up' })).toBeEnabled();
  expect(rendered.getByRole('region')).not.toHaveTextContent(/Fern|garden|call-1/iu);
});
