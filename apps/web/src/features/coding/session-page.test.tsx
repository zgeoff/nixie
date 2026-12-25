import { expect, test } from 'bun:test';
import { waitFor, within } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { burstQuietMs } from '../../system/live/create-burst-gatherer.ts';
import { LiveProvider } from '../../system/live/live-provider.tsx';
import { buildLiveStreams } from '../../system/test-utils/build-live-streams.ts';
import { buildMockWireEvent } from '../../system/test-utils/build-mock-wire-event.ts';
import { buildStubNixie } from '../../system/test-utils/build-stub-nixie.ts';
import { buildStubTimer } from '../../system/test-utils/build-stub-timer.ts';
import { renderWithRouter } from '../../system/test-utils/render-with-router.tsx';
import { codingModule } from './coding-module.tsx';
import { SessionPage } from './session-page.tsx';
import { buildMockSession } from './test-utils/build-mock-session.ts';
import type { OpenSession } from './types.ts';

function setupTest(session: OpenSession) {
  const stub = buildStubNixie({
    'coding.open': session,
    'coding.stop': { codingID: 'session-1', state: 'ended' },
    'coding.close': { codingID: 'session-1' },
    'coding.message': { codingID: 'session-1', messageID: 'message-1' },
    'kernel.pause': null,
  });

  const streams = buildLiveStreams();
  const timer = buildStubTimer();

  return {
    stub,
    user: userEvent.setup(),

    // Tells the page of an erase, as a forget in another tab does.
    pushErase: () => {
      streams.opened[0]?.push({
        kind: 'event',
        event: buildMockWireEvent({ eventKind: 'events.erased' }),
      });
    },
    passBurst: () => {
      timer.advance(burstQuietMs);
    },
    render: () =>
      renderWithRouter(
        <LiveProvider onRefused={() => {}}>
          <SessionPage codingID="session-1" />
        </LiveProvider>,
        {
          nixie: {
            ...stub.nixie,
            startTimer: timer.startTimer,
            client: { ...stub.nixie.client, follow: streams.clientFollow },
          },
          modules: [codingModule],
        },
      ),
    readPresses: () =>
      stub.calls
        .filter((call) => call.clientActionID !== undefined)
        .map((call) => ({ operation: call.operation, input: call.input })),
  };
}

test('it shows what a session was asked, what it waits for and what happened in it', async () => {
  const ctx = setupTest(
    buildMockSession({
      state: 'waiting',
      question: 'Oak or pine?',
      history: [
        { eventID: 'e-2', what: 'waiting', atMs: 1_800_000_000_000, text: 'Oak or pine?' },
        { eventID: 'e-1', what: 'progress', atMs: 1_799_000_000_000, text: 'Measured the gate.' },
      ],
    }),
  );

  const rendered = ctx.render();

  await rendered.findByText('Measured the gate.');

  const waits = rendered.getByRole('region', { name: 'What it waits for' });
  const history = rendered.getByRole('region', { name: 'Its history' });

  expect({
    title: rendered.getByRole('heading', { level: 1 }).textContent,
    brief: rendered.queryByText('Make the gate close.') !== null,
    state:
      rendered.queryByText(/^Waiting for you · runs outside nixie, which started it/u) !== null,
    waits: within(waits).queryByText('Oak or pine?') !== null,
    events: within(history)
      .getAllByRole('listitem')
      .map((item) => item.textContent),
  }).toStrictEqual({
    title: 'Fix the gate',
    brief: true,
    state: true,
    waits: true,
    events: [
      expect.stringMatching(/^It waits for an answer .*Oak or pine\?$/u),
      expect.stringMatching(/^It wrote a note on its progress .*Measured the gate\.$/u),
    ],
  });
});

test.each([
  {
    how: 'started',
    question: 'Stop this session? This also stops it in the coding service.',
    button: 'Stop the session',
  },
  {
    how: 'joined',
    question: 'Stop following this session? nixie only lets it go, and it keeps running.',
    button: 'Let it go',
  },
] as const)('it says what a stop does to a session that is $how, then stops it', async (row) => {
  const ctx = setupTest(buildMockSession({ how: row.how }));
  const rendered = ctx.render();

  const stop = await rendered.findByRole('button', { name: 'Stop' });

  await ctx.user.click(stop);

  const asked = rendered.queryByText(row.question) !== null;

  await ctx.user.click(rendered.getByRole('button', { name: row.button }));

  await waitFor(() => {
    expect({ asked, presses: ctx.readPresses() }).toStrictEqual({
      asked: true,
      presses: [{ operation: 'coding.stop', input: { codingID: 'session-1' } }],
    });
  });
});

test('it sends what you write as a message to the session', async () => {
  const ctx = setupTest(buildMockSession());
  const rendered = ctx.render();

  const box = await rendered.findByRole('textbox', { name: 'Message to the session' });

  await ctx.user.type(box, 'Which hinge?');
  await ctx.user.click(rendered.getByRole('button', { name: 'Send' }));
  await rendered.findByText('Sent. The answer comes into the history.');

  expect(ctx.readPresses()).toStrictEqual([
    { operation: 'coding.message', input: { codingID: 'session-1', text: 'Which hinge?' } },
  ]);
});

test('it pauses this session alone', async () => {
  const ctx = setupTest(buildMockSession());
  const rendered = ctx.render();

  const pause = await rendered.findByRole('button', { name: 'Pause' });

  await ctx.user.click(pause);

  await waitFor(() => {
    expect(ctx.readPresses()).toStrictEqual([
      {
        operation: 'kernel.pause',
        input: { only: { type: 'coding.session', id: 'session-1' } },
      },
    ]);
  });
});

test('it says that a paused session keeps running', async () => {
  const ctx = setupTest(buildMockSession({ isPaused: true }));
  const rendered = ctx.render();

  await rendered.findByText('Paused. The session keeps running.');

  expect(rendered.getByRole('button', { name: 'Resume' })).toBeEnabled();
});

test('it closes and forgets only a session that nixie no longer follows', async () => {
  const ctx = setupTest(buildMockSession({ state: 'ended', isFollowed: false }));
  const rendered = ctx.render();

  await rendered.findByRole('button', { name: 'Close' });

  expect({
    forget: rendered.queryByRole('button', { name: 'Forget' }) !== null,
    stop: rendered.queryByRole('button', { name: 'Stop' }),
    pause: rendered.queryByRole('button', { name: 'Pause' }),
    box: rendered.queryByRole('textbox', { name: 'Message to the session' }),
  }).toStrictEqual({ forget: true, stop: null, pause: null, box: null });
});

test('it takes the words of a session away once you forget it in another tab', async () => {
  const ctx = setupTest(
    buildMockSession({
      state: 'ended',
      isFollowed: false,
      history: [{ eventID: 'e-1', what: 'ended', atMs: 1_800_000_000_000, text: 'It closes.' }],
    }),
  );

  const rendered = ctx.render();

  await rendered.findByText('It closes.');

  ctx.stub.updateResult('coding.open', {
    kind: 'refused',
    actionID: 'action-1',
    refusal: { kind: 'unknown-session' },
    sentence: 'nixie knows no such coding session.',
  });

  ctx.pushErase();

  await waitFor(() => {
    ctx.passBurst();

    expect(rendered.getByRole('main').textContent).toBe(
      'CodingNo session has this ID. It may be forgotten.',
    );
  });
});

test('it keeps showing the session when a later read of it fails', async () => {
  const ctx = setupTest(buildMockSession());
  const rendered = ctx.render();

  await rendered.findByRole('heading', { name: 'Fix the gate' });

  ctx.stub.updateResult('coding.open', {
    kind: 'failed',
    actionID: 'action-1',
    reason: 'the store is full',
  });

  ctx.pushErase();

  await waitFor(() => {
    ctx.passBurst();

    expect(rendered.queryByText(/^The session did not load\./u)).not.toBeNull();
  });

  expect(rendered.queryByRole('heading', { name: 'Fix the gate' })).not.toBeNull();
});

test('it says to look in the service for a session whose start nixie lost', async () => {
  const ctx = setupTest(buildMockSession({ state: 'lost', isFollowed: false }));
  const rendered = ctx.render();

  await expect(
    rendered.findByText(/Look for it in the coding service, because nixie can’t stop it\./u),
  ).resolves.toBeInTheDocument();
});

test('it shows no state for a session that nixie joined', async () => {
  const ctx = setupTest(buildMockSession({ how: 'joined', state: 'waiting' }));
  const rendered = ctx.render();

  await rendered.findByText(/^runs outside nixie, which did not start it/u);

  expect(rendered.queryByText(/Waiting for you/u)).toBeNull();
});
