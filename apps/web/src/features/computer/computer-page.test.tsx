import { expect, onTestFinished, spyOn, test } from 'bun:test';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import {
  RouterProvider,
  createMemoryHistory,
  createRootRoute,
  createRouter,
} from '@tanstack/react-router';
import { act, fireEvent, waitFor, within } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import invariant from 'tiny-invariant';
import { buildOperationKey } from '../../system/act/build-operation-query.ts';
import { buildStubNixie } from '../../system/test-utils/build-stub-nixie.ts';
import { buildStubSockets } from '../../system/test-utils/build-stub-sockets.ts';
import { buildStubTimer } from '../../system/test-utils/build-stub-timer.ts';
import { render } from '../../system/test-utils/render.tsx';
import { ComputerPage } from './computer-page.tsx';
import { ComputerProvider } from './computer-provider.tsx';
import { HandOverNotice } from './hand-over-notice.tsx';
import { MOVING_RETRY_MS } from './start-live-desktop.ts';
import { TakeOverRequestContext } from './take-over-request-context.ts';
import { buildStubViewer } from './test-utils/build-stub-viewer.ts';

function setupTest() {
  const sockets = buildStubSockets<'computer.watch'>();
  const viewers = buildStubViewer();

  const stub = buildStubNixie({
    'computer.take-over': { takenOverAtMs: 1_800_000_000_000 },
    'computer.hand-back': { heldForMs: 60_000 },
  });

  const nixie = { ...stub.nixie, openSocket: sockets.openSocket };

  // The desktop shows on the page's newest connection.
  const showDesktop = () => {
    act(() => {
      sockets.opened.at(-1)?.accept({ connectionID: 'connection-1', actionID: 'action-1' });
      viewers.started.at(-1)?.events.onShown();
    });
  };

  const tell = (holder: 'here' | 'elsewhere' | 'nobody') => {
    act(() => {
      sockets.opened.at(-1)?.push(JSON.stringify({ kind: 'control', holder }));
    });
  };

  return { sockets, viewers, stub, nixie, showDesktop, tell };
}

test('it only watches until you press Take over', () => {
  const ctx = setupTest();
  const rendered = render(<ComputerPage startViewer={ctx.viewers.startViewer} />, ctx);
  const before = rendered.getByRole('status').textContent;

  ctx.showDesktop();

  expect({
    before,
    after: rendered.getByRole('status').textContent,
    calls: ctx.stub.calls.length,
  }).toStrictEqual({
    before: 'Connecting to the computer.',
    after: "Your input won't reach the computer until you take over.",
    calls: 0,
  });
});

test('it takes the desktop over for its own connection, then offers to hand it back', async () => {
  const ctx = setupTest();
  const rendered = render(<ComputerPage startViewer={ctx.viewers.startViewer} />, ctx);

  ctx.showDesktop();
  fireEvent.click(rendered.getByRole('button', { name: 'Take over' }));
  ctx.tell('here');

  const handBack = await rendered.findByRole('button', { name: 'Hand back' });

  fireEvent.click(handBack);
  ctx.tell('nobody');

  await rendered.findByRole('button', { name: 'Take over' });

  expect({
    calls: ctx.stub.calls.map((call) => [call.operation, call.input]),
    notices: rendered.queryAllByText('Your hold on the computer ended.').length,
  }).toStrictEqual({
    calls: [
      ['computer.take-over', { connectionID: 'connection-1' }],
      ['computer.hand-back', { connectionID: 'connection-1' }],
    ],
    notices: 0,
  });
});

test('it says so when your hold ends without your press', () => {
  const ctx = setupTest();
  const rendered = render(<ComputerPage startViewer={ctx.viewers.startViewer} />, ctx);

  ctx.showDesktop();
  ctx.tell('here');
  ctx.tell('nobody');

  expect(rendered.getAllByText('Your hold on the computer ended.')).toHaveLength(1);
});

test('it says why nixie refused the take-over, and offers it again', async () => {
  const ctx = setupTest();

  ctx.stub.updateResult('computer.take-over', {
    kind: 'refused',
    actionID: 'action-2',
    refusal: { kind: 'held' },
    sentence: 'Another open page holds the computer. Hand it back there first.',
  });

  const rendered = render(<ComputerPage startViewer={ctx.viewers.startViewer} />, ctx);

  ctx.showDesktop();
  fireEvent.click(rendered.getByRole('button', { name: 'Take over' }));

  const alert = await rendered.findByRole('alert');

  expect(alert).toHaveTextContent(
    'You did not take over the computer. Another open page holds the computer. Hand it back there first.',
  );

  expect(rendered.getByRole('button', { name: 'Take over' })).toBeEnabled();
});

test('it says that the assistant is mid-action when its action outlasts the take-over', async () => {
  const ctx = setupTest();

  ctx.stub.updateResult('computer.take-over', {
    kind: 'sent',
    actionID: 'action-2',
    outcome: { kind: 'failed', reason: 'the time to send it had passed', tooLate: true },
  });

  const rendered = render(<ComputerPage startViewer={ctx.viewers.startViewer} />, ctx);

  ctx.showDesktop();
  fireEvent.click(rendered.getByRole('button', { name: 'Take over' }));

  const alert = await rendered.findByRole('alert');

  expect(alert).toHaveTextContent(
    'You did not take over the computer. The assistant is mid-action. Try again in a moment.',
  );
});

test('it says so when a hand-back finds that this page no longer holds the desktop', async () => {
  const ctx = setupTest();

  ctx.stub.updateResult('computer.hand-back', {
    kind: 'refused',
    actionID: 'action-3',
    refusal: { kind: 'not-held' },
    sentence: 'This page does not hold the computer.',
  });

  const rendered = render(<ComputerPage startViewer={ctx.viewers.startViewer} />, ctx);

  ctx.showDesktop();
  ctx.tell('here');
  fireEvent.click(rendered.getByRole('button', { name: 'Hand back' }));

  const alert = await rendered.findByRole('alert');

  expect(alert).toHaveTextContent(
    'You did not hand the computer back. This page does not hold the computer.',
  );
});

test('it takes over once for a press of the banner, and not again after you hand back', async () => {
  const ctx = setupTest();

  ctx.stub.updateValue('computer.read', {
    hold: null,
    ask: { reason: 'the shop wants a code', askedAtMs: 1, lapsesAtMs: 3_600_001 },
  });

  const rendered = render(
    <ComputerProvider>
      <RouterProvider
        router={createRouter({
          routeTree: createRootRoute({
            component: () => (
              <>
                <HandOverNotice />
                <ComputerPage startViewer={ctx.viewers.startViewer} />
              </>
            ),
          }),
          history: createMemoryHistory({ initialEntries: ['/computer'] }),
        })}
      />
    </ComputerProvider>,
    ctx,
  );

  const reason = await rendered.findByText(/the shop wants a code/u);

  const banner = reason.closest<HTMLElement>('[role=status]');

  invariant(banner !== null, 'the banner holds its reason');

  ctx.showDesktop();
  fireEvent.click(within(banner).getByRole('button', { name: 'Take over' }));

  await waitFor(() => {
    expect(ctx.stub.calls.map((call) => call.operation)).toContain('computer.take-over');
  });

  ctx.tell('here');

  const handBack = await rendered.findByRole('button', { name: 'Hand back' });

  fireEvent.click(handBack);
  ctx.tell('nobody');

  const page = rendered.getByRole('main');

  await waitFor(() => {
    expect(within(page).getByRole('button', { name: 'Take over' })).toBeEnabled();
  });

  expect(
    ctx.stub.calls.map((call) => call.operation).filter((name) => name !== 'computer.read'),
  ).toStrictEqual(['computer.take-over', 'computer.hand-back']);
});

test('it drops the take-over of the banner when you leave before the desktop shows', async () => {
  const ctx = setupTest();
  const cleared = { count: 0 };

  const request = {
    isChecking: false,
    isCurrent: () => true,
    reason: null,
    isAsked: true,
    ask: () => {},
    clear: () => {
      cleared.count += 1;
    },
  };

  const rendered = render(
    <TakeOverRequestContext value={request}>
      <ComputerPage startViewer={ctx.viewers.startViewer} />
    </TakeOverRequestContext>,
    ctx,
  );

  const before = cleared.count;

  rendered.unmount();

  await waitFor(() => {
    expect({ before, after: cleared.count }).toStrictEqual({ before: 0, after: 1 });
  });
});

test('it says that another page holds the desktop, and offers no take-over', () => {
  const ctx = setupTest();
  const rendered = render(<ComputerPage startViewer={ctx.viewers.startViewer} />, ctx);

  ctx.showDesktop();
  ctx.tell('elsewhere');

  expect({
    line: rendered.getByRole('status').textContent,
    isDisabled: rendered.getByRole('button', { name: 'Take over' }).hasAttribute('disabled'),
  }).toStrictEqual({
    line: 'Another open page holds the computer. You can watch it here.',
    isDisabled: true,
  });
});

test('it takes over once by itself when the banner asked for it', async () => {
  const ctx = setupTest();
  const cleared = { count: 0 };

  const request = {
    isChecking: false,
    isCurrent: () => true,
    reason: null,
    isAsked: true,
    ask: () => {},
    clear: () => {
      cleared.count += 1;
      request.isAsked = false;
    },
  };

  const rendered = render(
    <TakeOverRequestContext value={request}>
      <ComputerPage startViewer={ctx.viewers.startViewer} />
    </TakeOverRequestContext>,
    ctx,
  );

  ctx.showDesktop();
  ctx.tell('here');

  await rendered.findByRole('button', { name: 'Hand back' });

  expect({
    cleared: cleared.count,
    calls: ctx.stub.calls.map((call) => call.operation),
  }).toStrictEqual({ cleared: 1, calls: ['computer.take-over'] });
});

test.each([
  ['here', 2000, 1, 0],
  ['here', 2001, 0, 1],
  ['nobody', 5, 0, 0],
] as const)(
  'it pastes for the page while %p holds, %i characters: %i pasted, %i refused',
  (holder, characters, pasted, refused) => {
    const ctx = setupTest();
    const rendered = render(<ComputerPage startViewer={ctx.viewers.startViewer} />, ctx);

    ctx.showDesktop();
    ctx.tell(holder);

    fireEvent.paste(rendered.getByRole('application'), {
      clipboardData: { getData: () => 'a'.repeat(characters) },
    });

    expect({
      pasted: ctx.viewers.started[0]?.pasted.length,
      refused: rendered.queryAllByText(/too long to paste/u).length,
    }).toStrictEqual({ pasted, refused });
  },
);

test('it opens a new connection when you press Watch again', () => {
  const ctx = setupTest();
  const rendered = render(<ComputerPage startViewer={ctx.viewers.startViewer} />, ctx);

  ctx.showDesktop();

  act(() => {
    ctx.sockets.opened[0]?.drop(1000);
  });

  const line = rendered.getByRole('status').textContent;

  fireEvent.click(rendered.getByRole('button', { name: 'Watch again' }));

  expect({ line, opened: ctx.sockets.opened.length }).toStrictEqual({
    line: 'The connection to the computer ended.',
    opened: 2,
  });
});

test('it moves the focus to the heading when Watch again goes', () => {
  const ctx = setupTest();
  const rendered = render(<ComputerPage startViewer={ctx.viewers.startViewer} />, ctx);

  ctx.showDesktop();

  act(() => {
    ctx.sockets.opened[0]?.drop(1000);
  });

  const again = rendered.getByRole('button', { name: 'Watch again' });

  again.focus();
  fireEvent.click(again);

  expect(again).not.toBeInTheDocument();
  expect(rendered.getByRole('heading', { name: 'Computer' })).toHaveFocus();
});

test('it keeps the focus on the button once you handed the computer back', async () => {
  const ctx = setupTest();
  const rendered = render(<ComputerPage startViewer={ctx.viewers.startViewer} />, ctx);

  ctx.showDesktop();
  ctx.tell('here');

  const handBack = rendered.getByRole('button', { name: 'Hand back' });

  handBack.focus();
  fireEvent.click(handBack);
  ctx.tell('nobody');

  const takeOver = await rendered.findByRole('button', { name: 'Take over' });

  expect(takeOver).toHaveFocus();
});

test('it puts text that the desktop copied on your clipboard at once, with no key pressed here', async () => {
  const ctx = setupTest();
  const written = spyOn(navigator.clipboard, 'writeText').mockResolvedValue();

  onTestFinished(() => {
    written.mockRestore();
  });

  const rendered = render(<ComputerPage startViewer={ctx.viewers.startViewer} />, ctx);

  ctx.showDesktop();
  ctx.tell('here');

  await act(async () => {
    ctx.viewers.started.at(-1)?.events.onCopy('high at six');

    await Promise.resolve();
  });

  expect({
    written: written.mock.calls,
    offers: rendered.queryAllByRole('button', { name: 'Copy it' }).length,
  }).toStrictEqual({ written: [['high at six']], offers: 0 });
});

test('it keeps text that the browser would not copy for a press of Copy it', async () => {
  const ctx = setupTest();

  const written = spyOn(navigator.clipboard, 'writeText')
    .mockRejectedValueOnce(new Error('no press asked for it'))
    .mockRejectedValueOnce(new Error('no press asked for it'))
    .mockResolvedValue();

  onTestFinished(() => {
    written.mockRestore();
  });

  const rendered = render(<ComputerPage startViewer={ctx.viewers.startViewer} />, ctx);

  ctx.showDesktop();
  ctx.tell('here');

  act(() => {
    ctx.viewers.started.at(-1)?.events.onCopy('high at six');
  });

  const offered = await rendered.findByRole('button', { name: 'Copy it' });

  fireEvent.click(offered);

  await waitFor(() => {
    expect(written).toHaveBeenCalledTimes(2);
  });

  // Refused again, so the button stays.
  const kept = await rendered.findByRole('button', { name: 'Copy it' });

  fireEvent.click(kept);

  await waitFor(() => {
    expect(rendered.queryByRole('button', { name: 'Copy it' })).toBeNull();
  });

  expect(written.mock.calls).toStrictEqual([['high at six'], ['high at six'], ['high at six']]);
});

test('it drops the copied text as your hold ends, and takes none while you only watch', async () => {
  const ctx = setupTest();

  const written = spyOn(navigator.clipboard, 'writeText').mockRejectedValue(
    new Error('the browser refuses'),
  );

  onTestFinished(() => {
    written.mockRestore();
  });

  const rendered = render(<ComputerPage startViewer={ctx.viewers.startViewer} />, ctx);

  const copy = () =>
    act(async () => {
      ctx.viewers.started.at(-1)?.events.onCopy('high at six');

      await Promise.resolve();
    });

  const countOffers = () => rendered.queryAllByRole('button', { name: 'Copy it' }).length;

  ctx.showDesktop();
  ctx.tell('here');

  await copy();

  const held = countOffers();

  ctx.tell('nobody');

  const released = countOffers();

  await copy();

  expect({ offers: [held, released, countOffers()], written: written.mock.calls }).toStrictEqual({
    offers: [1, 0, 0],
    written: [['high at six']],
  });
});

test('it offers no older text whose copy the browser refused after a newer one', async () => {
  const ctx = setupTest();
  const older = Promise.withResolvers<undefined>();

  const written = spyOn(navigator.clipboard, 'writeText')
    .mockReturnValueOnce(older.promise)
    .mockResolvedValue();

  onTestFinished(() => {
    written.mockRestore();
  });

  const rendered = render(<ComputerPage startViewer={ctx.viewers.startViewer} />, ctx);

  ctx.showDesktop();
  ctx.tell('here');

  await act(async () => {
    ctx.viewers.started.at(-1)?.events.onCopy('high at six');
    ctx.viewers.started.at(-1)?.events.onCopy('low at noon');
    older.reject(new Error('the browser refuses'));

    await older.promise.catch(() => {});
  });

  expect(rendered.queryAllByRole('button', { name: 'Copy it' })).toStrictEqual([]);
  expect(written).toHaveBeenCalledTimes(2);
});

test.each([false, true])(
  'it offers no text from a hold that ended before the copy failed, new hold %s',
  async (again) => {
    const ctx = setupTest();
    const answer = Promise.withResolvers<undefined>();
    const written = spyOn(navigator.clipboard, 'writeText').mockReturnValue(answer.promise);

    onTestFinished(() => {
      written.mockRestore();
    });

    const rendered = render(<ComputerPage startViewer={ctx.viewers.startViewer} />, ctx);

    ctx.showDesktop();
    ctx.tell('here');

    act(() => {
      ctx.viewers.started.at(-1)?.events.onCopy('high at six');
    });

    ctx.tell('nobody');

    if (again) {
      ctx.tell('here');
    }

    await act(async () => {
      answer.reject(new Error('the browser refuses'));

      await answer.promise.catch(() => {});
    });

    expect(rendered.queryByRole('button', { name: 'Copy it' })).toBeNull();
  },
);

test('it says that the computer wakes, and offers no take-over until it shows', () => {
  const ctx = setupTest();
  const rendered = render(<ComputerPage startViewer={ctx.viewers.startViewer} />, ctx);

  act(() => {
    ctx.sockets.opened[0]?.accept({ connectionID: 'connection-1', actionID: 'action-1' });
  });

  expect({
    line: rendered.getByRole('status').textContent,
    isDisabled: rendered.getByRole('button', { name: 'Take over' }).hasAttribute('disabled'),
  }).toStrictEqual({ line: 'The computer is waking.', isDisabled: true });
});

test('it offers no take-over while the computer moves, and takes it over once it shows', async () => {
  const ctx = setupTest();
  const timer = buildStubTimer();

  const rendered = render(<ComputerPage startViewer={ctx.viewers.startViewer} />, {
    nixie: { ...ctx.nixie, startTimer: timer.startTimer },
  });

  act(() => {
    ctx.sockets.opened[0]?.accept({ connectionID: 'connection-1', actionID: 'action-1' });
    ctx.sockets.opened[0]?.push(JSON.stringify({ kind: 'moving' }));
    ctx.sockets.opened[0]?.drop(1000);
  });

  const line = rendered.getByRole('status').textContent;
  const isDisabled = rendered.getByRole('button', { name: 'Take over' }).hasAttribute('disabled');

  act(() => {
    timer.advance(MOVING_RETRY_MS);
  });

  ctx.showDesktop();
  fireEvent.click(rendered.getByRole('button', { name: 'Take over' }));

  await waitFor(() => {
    expect(ctx.stub.calls.map((call) => call.operation)).toStrictEqual(['computer.take-over']);
  });

  expect({ line, isDisabled }).toStrictEqual({
    line: 'Your computer is moving to a new version.',
    isDisabled: true,
  });
});

test('it says what to change after a refused watch, and offers no retry', () => {
  const ctx = setupTest();
  const rendered = render(<ComputerPage startViewer={ctx.viewers.startViewer} />, ctx);

  act(() => {
    ctx.sockets.opened[0]?.answer({
      kind: 'denied',
      actionID: 'action-1',
      reason: { text: 'no screens after ten', credits: [] },
    });
  });

  expect(rendered.getByRole('status').textContent).toBe(
    'A rule refuses this: no screens after ten. To watch, change it in Rules.',
  );

  expect(rendered.queryByRole('button')).toBeNull();
});

test('it offers to watch again after the watch breaks', () => {
  const ctx = setupTest();
  const rendered = render(<ComputerPage startViewer={ctx.viewers.startViewer} />, ctx);

  act(() => {
    ctx.sockets.opened[0]?.answer({
      kind: 'failed',
      actionID: 'action-1',
      reason: 'the sandbox host is down',
    });
  });

  expect(rendered.getByRole('status')).toHaveTextContent(
    'It failed when it ran: the sandbox host is down.',
  );

  expect(rendered.getByRole('button', { name: 'Watch again' })).toBeEnabled();
});

test('it closes the connection as you leave the page', () => {
  const ctx = setupTest();
  const rendered = render(<ComputerPage startViewer={ctx.viewers.startViewer} />, ctx);

  ctx.showDesktop();
  rendered.unmount();

  expect({
    isClosed: ctx.sockets.opened[0]?.isClosed(),
    isStopped: ctx.viewers.started[0]?.isStopped(),
  }).toStrictEqual({ isClosed: true, isStopped: true });
});

test('it says that a paste left characters out', () => {
  const ctx = setupTest();
  const rendered = render(<ComputerPage startViewer={ctx.viewers.startViewer} />, ctx);

  ctx.showDesktop();
  ctx.tell('here');

  fireEvent.paste(rendered.getByRole('application'), {
    clipboardData: { getData: () => 'café' },
  });

  expect(rendered.getByRole('alert').textContent).toContain('Some characters did not reach');
});

test('it skips the desktop with Tab until this page holds it', async () => {
  const ctx = setupTest();
  const user = userEvent.setup();
  const rendered = render(<ComputerPage startViewer={ctx.viewers.startViewer} />, ctx);

  ctx.showDesktop();

  const desktop = rendered.getByRole('application');
  const watching = desktop.tabIndex;

  ctx.tell('here');

  await user.tab();

  const first = document.activeElement?.textContent;

  await user.tab();

  expect({ watching, first, focused: document.activeElement === desktop }).toStrictEqual({
    watching: -1,
    first: 'Hand back',
    focused: true,
  });

  expect(desktop).toHaveAccessibleDescription(/Tab and Escape/u);
});

test('it gives a disconnected desktop one way back and no inactive keyboard target', () => {
  const ctx = setupTest();
  const rendered = render(<ComputerPage startViewer={ctx.viewers.startViewer} />, ctx);

  ctx.showDesktop();

  act(() => {
    ctx.sockets.opened[0]?.drop(1000);
  });

  expect(rendered.queryByRole('application')).toBeNull();

  expect(rendered.getAllByRole('button').map((button) => button.textContent)).toStrictEqual([
    'Watch again',
  ]);
});

test.each([
  { change: 'withdrawn', ask: null },
  { change: 'replaced', ask: { reason: 'Pick a seat', askedAtMs: 100, lapsesAtMs: 4000 } },
])(
  'it cancels a queued take-over if the request is $change before the desktop opens',
  async (row) => {
    const ctx = setupTest();
    const user = userEvent.setup();

    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });

    ctx.stub.updateValue('computer.read', {
      hold: null,
      ask: { reason: 'Choose the delivery window', askedAtMs: 100, lapsesAtMs: 4000 },
    });

    const router = createRouter({
      routeTree: createRootRoute({
        component: () => (
          <>
            <HandOverNotice />
            <ComputerPage startViewer={ctx.viewers.startViewer} />
          </>
        ),
      }),
      history: createMemoryHistory({ initialEntries: ['/computer'] }),
    });

    const rendered = render(
      <QueryClientProvider client={client}>
        <ComputerProvider>
          <RouterProvider router={router} />
        </ComputerProvider>
      </QueryClientProvider>,
      ctx,
    );

    const reason = await rendered.findByText(/Choose the delivery window/u);

    const banner = reason.closest<HTMLElement>('[role=status]');

    invariant(banner !== null, 'the notice has a reason');

    await user.click(within(banner).getByRole('button', { name: 'Take over' }));

    ctx.stub.updateValue('computer.read', { hold: null, ask: row.ask });

    await act(async () => {
      await client.invalidateQueries({ queryKey: buildOperationKey('computer.read') });
    });

    await waitFor(() => {
      expect(rendered.queryByText(/Choose the delivery window/u)).toBeNull();
    });

    ctx.showDesktop();

    await rendered.findByText(/until you take over/u);

    expect(ctx.stub.calls.filter((call) => call.operation === 'computer.take-over')).toStrictEqual(
      [],
    );
  },
);

test('it explains a queued request and lets you cancel it while the desktop connects', async () => {
  const ctx = setupTest();
  const user = userEvent.setup();

  ctx.stub.updateValue('computer.read', {
    hold: null,
    ask: { reason: 'Choose a seat', askedAtMs: 10, lapsesAtMs: 500 },
  });

  const router = createRouter({
    routeTree: createRootRoute({
      component: () => (
        <>
          <HandOverNotice />
          <ComputerPage startViewer={ctx.viewers.startViewer} />
        </>
      ),
    }),
    history: createMemoryHistory({ initialEntries: ['/computer'] }),
  });

  const rendered = render(
    <ComputerProvider>
      <RouterProvider router={router} />
    </ComputerProvider>,
    ctx,
  );

  const reason = await rendered.findByText(/Choose a seat/u);

  const banner = reason.closest<HTMLElement>('[role=status]');

  invariant(banner !== null, 'the notice has a reason');

  await user.click(within(banner).getByRole('button', { name: 'Take over' }));

  const queued = await rendered.findByText('Waiting for the desktop before requesting control.');

  await user.click(rendered.getByRole('button', { name: 'Cancel take-over' }));

  ctx.showDesktop();

  await rendered.findByText(/until you take over/u);

  expect(queued).not.toBeInTheDocument();

  expect(ctx.stub.calls.filter((call) => call.operation === 'computer.take-over')).toStrictEqual(
    [],
  );
});

test.each([
  {
    outcome: 'withdrawn',
    answer: { kind: 'done', actionID: 'read-2', value: { hold: null, ask: null } },
    expected: 0,
  },
  {
    outcome: 'replaced',
    answer: {
      kind: 'done',
      actionID: 'read-2',
      value: { hold: null, ask: { reason: 'Choose a seat', askedAtMs: 10, lapsesAtMs: 500 } },
    },
    expected: 0,
  },
  { outcome: 'failed', answer: { kind: 'unreachable', operation: 'computer.read' }, expected: 0 },
  {
    outcome: 'unchanged',
    answer: {
      kind: 'done',
      actionID: 'read-2',
      value: { hold: null, ask: { reason: 'Pick a window', askedAtMs: 10, lapsesAtMs: 500 } },
    },
    expected: 1,
  },
] as const)(
  'it waits for a pending request refresh when the desktop opens and the result is $outcome',
  async (row) => {
    const ctx = setupTest();
    const user = userEvent.setup();

    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });

    ctx.stub.updateValue('computer.read', {
      hold: null,
      ask: { reason: 'Pick a window', askedAtMs: 10, lapsesAtMs: 500 },
    });

    const router = createRouter({
      routeTree: createRootRoute({
        component: () => (
          <>
            <HandOverNotice />
            <ComputerPage startViewer={ctx.viewers.startViewer} />
          </>
        ),
      }),
      history: createMemoryHistory({ initialEntries: ['/computer'] }),
    });

    const rendered = render(
      <QueryClientProvider client={client}>
        <ComputerProvider>
          <RouterProvider router={router} />
        </ComputerProvider>
      </QueryClientProvider>,
      ctx,
    );

    const reason = await rendered.findByText(/Pick a window/u);

    const banner = reason.closest<HTMLElement>('[role=status]');

    invariant(banner !== null, 'the notice has a reason');

    await user.click(within(banner).getByRole('button', { name: 'Take over' }));

    const gate = ctx.stub.hold('computer.read');
    const refresh = client.invalidateQueries({ queryKey: buildOperationKey('computer.read') });

    ctx.showDesktop();

    await rendered.findByText(/until you take over/u);

    const takeOvers = () =>
      ctx.stub.calls.filter((call) => call.operation === 'computer.take-over').length;

    const before = takeOvers();
    const waiting = rendered.queryByRole('button', { name: 'Cancel take-over' }) !== null;

    ctx.stub.updateResult('computer.read', row.answer);

    await act(async () => {
      gate.resolve();

      await refresh;
    });

    await waitFor(() => {
      expect(rendered.queryByRole('button', { name: 'Cancel take-over' })).toBeNull();
    });

    expect({ before, waiting, after: takeOvers() }).toStrictEqual({
      before: 0,
      waiting: true,
      after: row.expected,
    });
  },
);

test('it moves focus from the desktop to Hand back without activating it', async () => {
  const ctx = setupTest();
  const user = userEvent.setup();
  const rendered = render(<ComputerPage startViewer={ctx.viewers.startViewer} />, ctx);

  ctx.showDesktop();
  ctx.tell('here');

  const desktop = rendered.getByRole('application');

  await user.click(desktop);
  await user.keyboard('{Control>}{Alt>}[Period]{/Alt}{/Control}');

  expect(rendered.getByRole('button', { name: 'Hand back' })).toHaveFocus();
  expect(desktop).toHaveAccessibleDescription(/Ctrl\+Alt\+Period/u);
  expect(ctx.stub.calls).toStrictEqual([]);
});

test.each([
  '{Control>}[Period]{/Control}',
  '{Alt>}[Period]{/Alt}',
  '{Control>}{Alt>}{Shift>}[Period]{/Shift}{/Alt}{/Control}',
  '{Control>}{Alt>}[Comma]{/Alt}{/Control}',
])('it keeps focus on the desktop for %s', async (keys) => {
  const ctx = setupTest();
  const user = userEvent.setup();
  const rendered = render(<ComputerPage startViewer={ctx.viewers.startViewer} />, ctx);

  ctx.showDesktop();
  ctx.tell('here');

  const desktop = rendered.getByRole('application');

  await user.click(desktop);
  await user.keyboard(keys);

  expect(desktop).toHaveFocus();
  expect(ctx.stub.calls).toStrictEqual([]);
});
