import { expect, test } from 'bun:test';
import {
  RouterProvider,
  createMemoryHistory,
  createRootRoute,
  createRouter,
} from '@tanstack/react-router';
import { act, waitFor, within } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { burstQuietMs } from '../../system/live/create-burst-gatherer.ts';
import { LiveProvider } from '../../system/live/live-provider.tsx';
import { buildLiveStreams } from '../../system/test-utils/build-live-streams.ts';
import { buildMockWireEvent } from '../../system/test-utils/build-mock-wire-event.ts';
import { buildStubNixie } from '../../system/test-utils/build-stub-nixie.ts';
import { buildStubPage } from '../../system/test-utils/build-stub-page.ts';
import { buildStubTimer } from '../../system/test-utils/build-stub-timer.ts';
import { render } from '../../system/test-utils/render.tsx';
import { codingModule } from './coding-module.tsx';
import { buildMockSession } from './test-utils/build-mock-session.ts';
import type { OpenSession } from './types.ts';

function setupTest(session: OpenSession) {
  const stub = buildStubNixie({
    'coding.open': session,
    'coding.stop': { codingID: 'session-1', state: 'ended' },
    'coding.close': { codingID: 'session-1' },
    'coding.forget': { codingID: 'session-1' },
    'coding.message': { codingID: 'session-1', messageID: 'message-1' },
    'kernel.pause': null,
  });

  const streams = buildLiveStreams();
  const timer = buildStubTimer();
  const page = buildStubPage();
  const rootRoute = createRootRoute();

  // The live updates stay open around the pages, as they do in the app.
  const router = createRouter({
    history: createMemoryHistory({ initialEntries: ['/coding/session-1'] }),
    routeTree: rootRoute.addChildren(codingModule.routes?.(rootRoute) ?? []),
  });

  // Tells the page of an erase, as a forget in another tab does.
  const pushErase = (): void => {
    act(() => {
      streams.opened[0]?.push({
        kind: 'event',
        event: buildMockWireEvent({
          eventKind: 'events.erased',
          subject: { type: 'coding.session', id: 'subject-1' },
        }),
      });
    });
  };

  const countReads = (): number =>
    stub.calls.filter((call) => call.operation === 'coding.open').length;

  return {
    stub,
    page,
    user: userEvent.setup(),
    pushErase,
    passBurst: () => {
      act(() => {
        timer.advance(burstQuietMs);
      });
    },

    // Tells the page of an erase, and waits until the page has read its session again.
    readAgainAfterErase: async () => {
      const before = countReads();

      pushErase();

      await waitFor(() => {
        timer.advance(burstQuietMs);

        expect(countReads()).toBeGreaterThan(before);
      });
    },

    // Opens the page's stream of this number, counted from 1, as nixie does.
    openStream: async (number: number) => {
      await waitFor(() => {
        expect(streams.opened).toHaveLength(number);
      });

      act(() => {
        streams.opened.at(-1)?.push({ kind: 'opened', feedID: 'feed-1', headSeq: 1 });
      });
    },

    openSession: (codingID: string) =>
      act(async () => {
        await router.navigate({ to: `/coding/${codingID}` });
      }),
    render: () =>
      render(
        <LiveProvider onRefused={() => {}}>
          <RouterProvider router={router} />
        </LiveProvider>,
        {
          nixie: {
            ...stub.nixie,
            page: page.view,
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

  const waits = rendered.getByRole('region', { name: 'Question' });
  const history = rendered.getByRole('region', { name: 'History' });

  expect({
    title: rendered.getByRole('heading', { level: 1 }).textContent,
    brief: rendered.queryByText('Make the gate close.') !== null,
    state: rendered.queryByText('Waiting for you') !== null,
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
      expect.stringMatching(/^Waiting for an answer.*Oak or pine\?$/u),
      expect.stringMatching(/^Progress.*Measured the gate\.$/u),
    ],
  });
});

test('it shows what you wrote to a session among what happened in it', async () => {
  const ctx = setupTest(
    buildMockSession({
      history: [
        { eventID: 'e-3', what: 'message-failed', atMs: 1_800_000_000_000, text: 'Still there?' },
        { eventID: 'e-2', what: 'answered', atMs: 1_799_000_000_000, text: 'The upper one.' },
        { eventID: 'e-1', what: 'message-sent', atMs: 1_798_000_000_000, text: 'Which hinge?' },
      ],
    }),
  );

  const rendered = ctx.render();

  await rendered.findByText('Which hinge?');

  const history = rendered.getByRole('region', { name: 'History' });

  expect(
    within(history)
      .getAllByRole('listitem')
      .map((item) => item.textContent),
  ).toStrictEqual([
    expect.stringMatching(/^Message not delivered.*Still there\?$/u),
    expect.stringMatching(/^Reply.*The upper one\.$/u),
    expect.stringMatching(/^Message sent.*Which hinge\?$/u),
  ]);
});

test.each([
  {
    how: 'started',
    trigger: 'Stop',
    question: 'This also stops the session in the coding service.',
    button: 'Stop the session',
  },
  {
    how: 'joined',
    trigger: 'Stop following',
    question:
      'The session keeps running in the coding service. You’ll stop receiving updates here.',
    button: 'Stop following',
  },
] as const)('it says what a stop does to a session that is $how, then stops it', async (row) => {
  const ctx = setupTest(buildMockSession({ how: row.how }));
  const rendered = ctx.render();

  const stop = await rendered.findByRole('button', { name: row.trigger });

  await ctx.user.click(stop);

  const asked = rendered.queryByText(row.question) !== null;

  await ctx.user.click(
    within(rendered.getByRole('dialog')).getByRole('button', { name: row.button }),
  );

  await waitFor(() => {
    expect({ asked, presses: ctx.readPresses() }).toStrictEqual({
      asked: true,
      presses: [{ operation: 'coding.stop', input: { codingID: 'session-1' } }],
    });
  });
});

test('it keeps a joined session running when you dismiss the stop-following question', async () => {
  const ctx = setupTest(buildMockSession({ how: 'joined' }));
  const page = ctx.render();

  const stop = await page.findByRole('button', { name: 'Stop following' });

  await ctx.user.click(stop);

  const dialog = page.getByRole('dialog', { name: 'Stop following this session?' });

  expect(within(dialog).getByRole('button', { name: 'Keep following' })).toHaveFocus();
  expect(dialog).toHaveTextContent('keeps running');

  await ctx.user.keyboard('{Escape}');

  expect(stop).toHaveFocus();
  expect(ctx.readPresses()).toHaveLength(0);
});

test('it sends what you write as a message to the session', async () => {
  const ctx = setupTest(buildMockSession());
  const rendered = ctx.render();

  const box = await rendered.findByRole('textbox', { name: 'Message to the session' });

  await ctx.user.type(box, 'Which hinge?');
  await ctx.user.click(rendered.getByRole('button', { name: 'Send' }));
  await rendered.findByText('Sent. Replies appear in the history.');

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

test('it resumes a paused session alone', async () => {
  const ctx = setupTest(buildMockSession({ isPaused: true }));
  const rendered = ctx.render();

  const resume = await rendered.findByRole('button', { name: 'Resume' });

  await ctx.user.click(resume);

  await waitFor(() => {
    expect(ctx.readPresses()).toStrictEqual([
      {
        operation: 'kernel.resume',
        input: { only: { type: 'coding.session', id: 'session-1' } },
      },
    ]);
  });
});

test('it closes a session that ended on a press', async () => {
  const ctx = setupTest(buildMockSession({ state: 'ended', isFollowed: false }));
  const rendered = ctx.render();

  const close = await rendered.findByRole('button', { name: 'Remove from list' });

  await ctx.user.click(close);

  expect(ctx.readPresses()).toHaveLength(0);

  await ctx.user.click(rendered.getByRole('button', { name: 'Remove' }));

  await waitFor(() => {
    expect(ctx.readPresses()).toStrictEqual([
      { operation: 'coding.close', input: { codingID: 'session-1' } },
    ]);
  });
});

test('it says why a message was not sent, and keeps its text', async () => {
  const ctx = setupTest(buildMockSession());

  ctx.stub.updateResult('coding.message', {
    kind: 'sent',
    actionID: 'action-1',
    outcome: { kind: 'failed', reason: 'The coding session has ended.' },
  });

  const rendered = ctx.render();

  const box = await rendered.findByRole('textbox', { name: 'Message to the session' });

  await ctx.user.type(box, 'Which hinge?');
  await ctx.user.click(rendered.getByRole('button', { name: 'Send' }));

  const alert = await rendered.findByRole('alert');

  expect(alert).toHaveTextContent(
    'The message was not sent. Sending it failed: The coding session has ended.',
  );

  expect(box).toHaveValue('Which hinge?');
});

test('it closes and forgets only a session that nixie no longer follows', async () => {
  const ctx = setupTest(buildMockSession({ state: 'ended', isFollowed: false }));
  const rendered = ctx.render();

  await rendered.findByRole('button', { name: 'Remove from list' });

  expect({
    forget: rendered.queryByRole('button', { name: 'Session actions' }) !== null,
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
      'CodingSession goneNo session has this ID. It may be forgotten.',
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

test('it keeps the words of a forgotten session away when a later read of it fails', async () => {
  const ctx = setupTest(buildMockSession());
  const rendered = ctx.render();

  await rendered.findByRole('heading', { name: 'Fix the gate' });

  ctx.stub.updateResult('coding.open', {
    kind: 'refused',
    actionID: 'action-1',
    refusal: { kind: 'unknown-session' },
    sentence: 'nixie knows no such coding session.',
  });

  await ctx.readAgainAfterErase();
  await rendered.findByText('No session has this ID. It may be forgotten.');

  ctx.stub.updateResult('coding.open', {
    kind: 'failed',
    actionID: 'action-1',
    reason: 'the store is full',
  });

  // the page has drawn the end of the first read by the time the second one starts
  await ctx.readAgainAfterErase();
  await ctx.readAgainAfterErase();

  expect(rendered.getByRole('main').textContent).toBe(
    'CodingSession goneNo session has this ID. It may be forgotten.',
  );
});

test('it takes the words of a session away once its earlier history finds it forgotten', async () => {
  const ctx = setupTest(buildMockSession({ next: 5 }));
  const rendered = ctx.render();

  const earlier = await rendered.findByRole('button', { name: 'Show earlier' });

  ctx.stub.updateResult('coding.open', {
    kind: 'refused',
    actionID: 'action-1',
    refusal: { kind: 'unknown-session' },
    sentence: 'nixie knows no such coding session.',
  });

  await ctx.user.click(earlier);

  await waitFor(() => {
    expect(rendered.getByRole('main').textContent).toBe(
      'CodingSession goneNo session has this ID. It may be forgotten.',
    );
  });
});

test('it keeps the words of a forgotten session away when an answer from before the forget comes late', async () => {
  const ctx = setupTest(buildMockSession({ next: 5 }));
  const rendered = ctx.render();

  const earlier = await rendered.findByRole('button', { name: 'Show earlier' });

  const late = ctx.stub.hold('coding.open');

  await ctx.readAgainAfterErase();

  ctx.stub.release('coding.open');

  ctx.stub.updateResult('coding.open', {
    kind: 'refused',
    actionID: 'action-1',
    refusal: { kind: 'unknown-session' },
    sentence: 'nixie knows no such coding session.',
  });

  await ctx.user.click(earlier);
  await rendered.findByText('No session has this ID. It may be forgotten.');

  ctx.stub.updateValue('coding.open', buildMockSession({ next: 5 }));
  late.resolve();

  // the late answer has landed by the time the page reads again, and that read never ends
  await rendered.findByText('No session has this ID. It may be forgotten.');

  ctx.stub.hold('coding.open');

  await ctx.readAgainAfterErase();

  expect(rendered.getByRole('main').textContent).toBe(
    'CodingSession goneNo session has this ID. It may be forgotten.',
  );
});

test('it keeps the buttons of the next session on after one was forgotten while the page was hidden', async () => {
  const ctx = setupTest(buildMockSession());
  const rendered = ctx.render();

  await rendered.findByRole('heading', { name: 'Fix the gate' });

  act(() => {
    ctx.page.hide();
  });

  ctx.stub.updateResult('coding.open', {
    kind: 'refused',
    actionID: 'action-1',
    refusal: { kind: 'unknown-session' },
    sentence: 'nixie knows no such coding session.',
  });

  act(() => {
    ctx.page.show();
  });

  await ctx.openStream(2);
  await rendered.findByText('No session has this ID. It may be forgotten.');

  ctx.stub.updateValue(
    'coding.open',
    buildMockSession({ codingID: 'session-2', name: 'Paint the shed' }),
  );

  await ctx.openSession('session-2');
  await rendered.findByRole('heading', { name: 'Paint the shed' });

  await waitFor(() => {
    expect(rendered.getByRole('button', { name: 'Pause' })).toBeEnabled();
  });
});

test('it shows none of the words of a session that you forgot here when you go back to it', async () => {
  const ctx = setupTest(buildMockSession({ state: 'ended', isFollowed: false }));
  const rendered = ctx.render();

  const open = await rendered.findByRole('button', { name: 'Session actions' });

  await ctx.user.click(open);
  await ctx.user.click(rendered.getByRole('menuitem', { name: 'Forget' }));

  const forget = rendered.getByRole('button', { name: 'Forget for good' });

  await waitFor(() => {
    expect(forget).toBeEnabled();
  });

  await ctx.user.click(forget);
  await rendered.findByText('The session is forgotten.');

  ctx.stub.updateValue(
    'coding.open',
    buildMockSession({ codingID: 'session-2', name: 'Paint the shed' }),
  );

  await ctx.openSession('session-2');
  await rendered.findByRole('heading', { name: 'Paint the shed' });

  // nixie has not answered yet when the page draws again
  ctx.stub.hold('coding.open');

  await ctx.openSession('session-1');

  await waitFor(() => {
    expect(rendered.getByRole('main').textContent).toBe('CodingCoding sessionLoading the session…');
  });
});

test('it shows none of the words of a session forgotten in another tab when you go back to it', async () => {
  const ctx = setupTest(buildMockSession());
  const rendered = ctx.render();

  await rendered.findByRole('heading', { name: 'Fix the gate' });

  ctx.stub.updateValue(
    'coding.open',
    buildMockSession({ codingID: 'session-2', name: 'Paint the shed' }),
  );

  await ctx.openSession('session-2');
  await rendered.findByRole('heading', { name: 'Paint the shed' });
  await ctx.readAgainAfterErase();

  // nixie has not answered yet when the page draws again
  ctx.stub.hold('coding.open');

  await ctx.openSession('session-1');

  await waitFor(() => {
    expect(rendered.getByRole('main').textContent).toBe('CodingCoding sessionLoading the session…');
  });
});

test('it shows none of the words of a session that you left while nixie read it again', async () => {
  const ctx = setupTest(buildMockSession());
  const rendered = ctx.render();

  await rendered.findByRole('heading', { name: 'Fix the gate' });

  // the answer to this read never comes
  ctx.stub.hold('coding.open');

  await ctx.readAgainAfterErase();

  ctx.stub.release('coding.open');

  ctx.stub.updateValue(
    'coding.open',
    buildMockSession({ codingID: 'session-2', name: 'Paint the shed' }),
  );

  await ctx.openSession('session-2');
  await rendered.findByRole('heading', { name: 'Paint the shed' });

  ctx.stub.hold('coding.open');

  await ctx.openSession('session-1');

  await waitFor(() => {
    expect(rendered.getByRole('main').textContent).toBe('CodingCoding sessionLoading the session…');
  });
});

test('it keeps the message you type to a session when another one is forgotten', async () => {
  const ctx = setupTest(buildMockSession());
  const rendered = ctx.render();

  const box = await rendered.findByRole('textbox', { name: 'Message to the session' });

  await ctx.user.type(box, 'Which hinge?');

  ctx.stub.updateValue('coding.open', buildMockSession({ question: 'Oak or pine?' }));

  // the question shows that the page has drawn the new read
  await ctx.readAgainAfterErase();
  await rendered.findByText('Oak or pine?');

  expect(rendered.getByRole('textbox', { name: 'Message to the session' })).toHaveValue(
    'Which hinge?',
  );
});

test('it says to look in the service for a session whose start nixie lost', async () => {
  const ctx = setupTest(buildMockSession({ state: 'lost', isFollowed: false }));
  const rendered = ctx.render();

  await expect(
    rendered.findByText(/Look for it in the coding service, because nixie can’t stop it\./u),
  ).resolves.toBeInTheDocument();
});

test('it says that a session had no event yet', async () => {
  const ctx = setupTest(buildMockSession({ lastEventAtMs: null }));
  const rendered = ctx.render();

  await rendered.findByText('Started by nixie');

  expect(rendered.getByText('studio/default')).toBeVisible();
  expect(rendered.getByText('No events yet')).toBeVisible();
});

test('it says that a joined session you let go may still run', async () => {
  const ctx = setupTest(buildMockSession({ how: 'joined', isFollowed: false }));
  const rendered = ctx.render();

  await expect(
    rendered.findByText('No longer followed. It may still be running.'),
  ).resolves.toBeInTheDocument();
});

test('it shows no state for a session that nixie joined', async () => {
  const ctx = setupTest(buildMockSession({ how: 'joined', state: 'waiting' }));
  const rendered = ctx.render();

  await rendered.findByText('Joined by nixie');

  expect(rendered.queryByText(/Waiting for you/u)).toBeNull();
});

test('it shows a pending start without saying the session runs', async () => {
  const ctx = setupTest(buildMockSession({ state: 'starting', isFollowed: false }));
  const rendered = ctx.render();

  await expect(
    rendered.findByText('Awaiting confirmation from the service'),
  ).resolves.toBeInTheDocument();

  expect(rendered.queryByText('nixie isn’t following this session.')).toBeNull();
});

test('it leaves a released session’s last question in history only', async () => {
  const ctx = setupTest(
    buildMockSession({
      state: 'waiting',
      isFollowed: false,
      question: 'Oak or pine?',
      history: [{ eventID: 'e-1', what: 'waiting', atMs: 1_800_000_000_000, text: 'Oak or pine?' }],
    }),
  );

  const rendered = ctx.render();

  await rendered.findByText('No longer followed. It may still be running.');

  expect({
    current: rendered.queryByText('Waiting for you'),
    question: rendered.queryByRole('region', { name: 'Question' }),
    copies: rendered.getAllByText(/Oak or pine/u).length,
  }).toStrictEqual({ current: null, question: null, copies: 1 });
});

test('it names an unnamed session just as the session list does', async () => {
  const ctx = setupTest(buildMockSession({ name: '' }));
  const rendered = ctx.render();

  await expect(
    rendered.findByRole('heading', { level: 1, name: 'Unnamed session' }),
  ).resolves.toBeVisible();
});

test('it retries the missing page of earlier events and keeps recent events in view', async () => {
  const ctx = setupTest(
    buildMockSession({
      next: 5,
      history: [{ eventID: 'newer', what: 'progress', atMs: 2000, text: 'Set the latch.' }],
    }),
  );

  const rendered = ctx.render();

  const earlier = await rendered.findByRole('button', { name: 'Show earlier' });

  ctx.stub.updateResult('coding.open', {
    kind: 'failed',
    actionID: 'action-1',
    reason: 'the store is full',
  });

  await ctx.user.click(earlier);

  const alert = await rendered.findByRole('alert');

  expect(alert).toHaveTextContent('Earlier events did not load.');

  ctx.stub.updateValue(
    'coding.open',
    buildMockSession({
      history: [{ eventID: 'older', what: 'progress', atMs: 1000, text: 'Fit the frame.' }],
    }),
  );

  await ctx.user.click(earlier);
  await rendered.findByText('Fit the frame.');

  expect(rendered.getByText('Set the latch.')).toBeVisible();
  expect(ctx.stub.calls.at(-1)?.input).toStrictEqual({ codingID: 'session-1', before: 5 });
});
