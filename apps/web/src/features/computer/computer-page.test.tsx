import { expect, onTestFinished, spyOn, test } from 'bun:test';
import { act, fireEvent, waitFor } from '@testing-library/react';
import { buildStubNixie } from '../../system/test-utils/build-stub-nixie.ts';
import { buildStubSockets } from '../../system/test-utils/build-stub-sockets.ts';
import { buildStubTimer } from '../../system/test-utils/build-stub-timer.ts';
import { render } from '../../system/test-utils/render.tsx';
import { ComputerPage } from './computer-page.tsx';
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

test('it says why nixie refused the watch, and offers to watch again', () => {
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
    'A rule refuses this: no screens after ten.',
  );

  expect(rendered.getAllByRole('button', { name: 'Watch again' })).toHaveLength(1);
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
