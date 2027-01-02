import { expect, mock, test } from 'bun:test';
import { act, fireEvent, waitFor } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { buildStubNixie } from '../../system/test-utils/build-stub-nixie.ts';
import { buildStubPage } from '../../system/test-utils/build-stub-page.ts';
import { buildStubSockets } from '../../system/test-utils/build-stub-sockets.ts';
import { renderWithRouter } from '../../system/test-utils/render-with-router.tsx';
import { ComputerGlance } from './computer-glance.tsx';
import { buildStubViewer } from './test-utils/build-stub-viewer.ts';
import type { StartViewer } from './types.ts';

function setupTest() {
  const sockets = buildStubSockets<'computer.watch'>();
  const viewers = buildStubViewer();
  const page = buildStubPage();
  const stub = buildStubNixie({});
  const nixie = { ...stub.nixie, openSocket: sockets.openSocket, page: page.view };

  const renderGlance = (readViewer: () => Promise<StartViewer>) =>
    renderWithRouter(<ComputerGlance readViewer={readViewer} />, { nixie });

  const show = async () => {
    const rendered = renderGlance(() => Promise.resolve(viewers.startViewer));

    const button = await rendered.findByRole('button', { name: 'Watch live' });

    fireEvent.click(button);

    await waitFor(() => {
      expect(sockets.opened.map((socket) => socket.input)).toStrictEqual([{ preview: true }, {}]);
    });

    return rendered;
  };

  return { page, renderGlance, show, sockets, viewers };
}

test('it offers the full page without loading a viewer or asking to wake an idle computer', async () => {
  const ctx = setupTest();
  const loads: string[] = [];

  const rendered = ctx.renderGlance(() => {
    loads.push('viewer');

    return Promise.resolve(ctx.viewers.startViewer);
  });

  const link = await rendered.findByRole('link', { name: 'Full view' });

  await waitFor(() => {
    expect(ctx.sockets.opened).toHaveLength(1);
  });

  act(() => {
    ctx.sockets.opened[0]?.accept({ connectionID: 'peek', actionID: 'glance' });
    ctx.sockets.opened[0]?.push(JSON.stringify({ kind: 'idle' }));
  });

  expect(rendered.getByRole('heading', { name: 'Computer' })).toBeInTheDocument();
  expect(rendered.getByRole('button', { name: 'Watch live' })).toBeEnabled();

  expect({
    href: link.getAttribute('href'),
    loads,
    opened: ctx.sockets.opened.map((socket) => socket.input),
  }).toStrictEqual({
    href: '/computer',
    loads: [],
    opened: [{ preview: true }],
  });
});

test('it watches without forwarding input and closes the viewer when you stop watching', async () => {
  const ctx = setupTest();

  const rendered = await ctx.show();

  const [, socket] = ctx.sockets.opened;

  act(() => {
    socket?.accept({ connectionID: 'window', actionID: 'watch' });
    ctx.viewers.started[0]?.events.onShown();
    socket?.push(JSON.stringify({ kind: 'control', holder: 'here' }));
    socket?.push(new Uint8Array([1, 2]).buffer);
  });

  const [viewer] = ctx.viewers.started;

  expect(rendered.getByRole('status')).toHaveTextContent('View only');

  fireEvent.click(rendered.getByRole('button', { name: 'Stop watching' }));

  expect({
    frames: viewer?.received,
    sentInput: viewer?.inputs.includes(true),
    stopped: viewer?.isStopped(),
    closed: socket?.isClosed(),
  }).toStrictEqual({ frames: [[1, 2]], sentInput: false, stopped: true, closed: true });
});

test('it starts and stops from the keyboard without losing focus', async () => {
  const ctx = setupTest();
  const user = userEvent.setup();
  const rendered = ctx.renderGlance(() => Promise.resolve(ctx.viewers.startViewer));

  const watch = await rendered.findByRole('button', { name: 'Watch live' });

  watch.focus();

  await user.keyboard('{Enter}');

  await waitFor(() => {
    expect(ctx.sockets.opened).toHaveLength(2);
  });

  expect(rendered.getByRole('button', { name: 'Stop watching' })).toHaveFocus();

  await user.keyboard(' ');

  expect(watch).toHaveFocus();
  expect(watch).toHaveTextContent('Watch live');
  expect(ctx.sockets.opened[1]?.isClosed()).toBe(true);
});

test('it lets you reconnect directly when the live preview breaks', async () => {
  const ctx = setupTest();
  const user = userEvent.setup();

  const rendered = await ctx.show();

  act(() => {
    ctx.sockets.opened[1]?.accept({ connectionID: 'viewer', actionID: 'watch' });
    ctx.viewers.started[0]?.events.onBroken();
  });

  expect(rendered.getByRole('status')).toHaveTextContent('The computer is unavailable.');

  await user.click(rendered.getByRole('button', { name: 'Reconnect' }));

  await waitFor(() => {
    expect(ctx.sockets.opened).toHaveLength(3);
  });

  expect(ctx.sockets.opened[1]?.isClosed()).toBe(true);
  expect(rendered.getByRole('status')).toHaveTextContent('Connecting…');
});

test('it closes a manual watch in the background and only reconnects passively', async () => {
  const ctx = setupTest();

  const rendered = await ctx.show();

  act(() => {
    ctx.page.hide();
    ctx.page.show();
  });

  expect({
    closed: ctx.sockets.opened.map((socket) => socket.isClosed()),
    requests: ctx.sockets.opened.map((socket) => socket.input),
    label: rendered.getByRole('button').textContent,
  }).toStrictEqual({
    closed: [true, true, false],
    requests: [{ preview: true }, {}, { preview: true }],
    label: 'Watch live',
  });
});

test('it shows the refusal instead of a blank screen', async () => {
  const ctx = setupTest();

  const rendered = await ctx.show();

  act(() => {
    ctx.sockets.opened[1]?.answer({
      kind: 'denied',
      actionID: 'watch',
      reason: { text: 'studio is closed', credits: [] },
    });
  });

  expect(rendered.getByRole('status').textContent).toContain('studio is closed');
});

test('it offers no retry when this installation has no computer', async () => {
  const ctx = setupTest();

  const rendered = await ctx.show();

  act(() => {
    ctx.sockets.opened[1]?.answer({
      kind: 'refused',
      actionID: 'watch',
      refusal: { kind: 'no-computer', message: 'This nixie has no computer to watch.' },
      sentence: 'This nixie has no computer to watch.',
    });
  });

  expect(rendered.getByRole('status')).toHaveTextContent('This nixie has no computer to watch.');
  expect(rendered.queryByRole('button')).toBeNull();
  expect(ctx.viewers.started).toHaveLength(0);
});

test('it opens no manual watch if the viewer fails to load', async () => {
  const ctx = setupTest();
  const rendered = ctx.renderGlance(() => Promise.reject(new Error('viewer unavailable')));

  const show = await rendered.findByRole('button', { name: 'Watch live' });

  fireEvent.click(show);

  const failure = await rendered.findByText(/The viewer didn’t load/u);

  expect({
    visible: failure.isConnected,
    opened: ctx.sockets.opened.map((socket) => socket.input),
  }).toStrictEqual({
    visible: true,
    opened: [{ preview: true }],
  });
});

test('it tries the viewer again without reloading the conversation', async () => {
  const ctx = setupTest();
  const user = userEvent.setup();

  const load = mock(() => Promise.resolve(ctx.viewers.startViewer)).mockRejectedValueOnce(
    new Error('unavailable'),
  );

  const rendered = ctx.renderGlance(load);

  const show = await rendered.findByRole('button', { name: 'Watch live' });

  await user.click(show);
  await rendered.findByText(/The viewer didn’t load/u);

  expect(ctx.sockets.opened.map((socket) => socket.input)).toStrictEqual([{ preview: true }]);

  await user.click(rendered.getByRole('button', { name: 'Try again' }));

  await waitFor(() => {
    expect(ctx.sockets.opened).toHaveLength(2);
  });

  expect(load).toHaveBeenCalledTimes(2);
});

test('it shows the active desktop automatically and returns to the sleeping monitor when the desktop ends', async () => {
  const ctx = setupTest();
  const rendered = ctx.renderGlance(() => Promise.resolve(ctx.viewers.startViewer));

  await waitFor(() => {
    expect(ctx.sockets.opened).toHaveLength(1);
  });

  const [socket] = ctx.sockets.opened;

  act(() => {
    socket?.accept({ connectionID: 'peek', actionID: 'glance' });
    socket?.push(JSON.stringify({ kind: 'idle' }));
    socket?.push(JSON.stringify({ kind: 'preview', generation: 1 }));
    socket?.push(new Uint8Array([1, 2]).buffer);
  });

  await waitFor(() => {
    expect(ctx.viewers.started).toHaveLength(1);
  });

  const [viewer] = ctx.viewers.started;

  act(() => {
    viewer?.events.onShown();
    socket?.push(JSON.stringify({ kind: 'control', holder: 'here' }));
  });

  const visible = rendered.getByLabelText('Computer preview').hidden === false;

  act(() => {
    socket?.push(JSON.stringify({ kind: 'idle' }));
  });

  expect({
    visible,
    hidden: rendered.getByLabelText('Computer preview').hidden,
    sentInput: viewer?.inputs.includes(true),
    frames: viewer?.received,
    stopped: viewer?.isStopped(),
    requests: ctx.sockets.opened.map((opened) => opened.input),
    label: rendered.getByRole('button').textContent,
  }).toStrictEqual({
    visible: true,
    hidden: true,
    sentInput: false,
    frames: [[1, 2]],
    stopped: true,
    requests: [{ preview: true }],
    label: 'Watch live',
  });
});

test('it ends the preview when you hide the tab and closes the next one when you leave', async () => {
  const ctx = setupTest();
  const rendered = ctx.renderGlance(() => Promise.resolve(ctx.viewers.startViewer));

  await waitFor(() => {
    expect(ctx.sockets.opened).toHaveLength(1);
  });

  act(() => {
    ctx.sockets.opened[0]?.accept({ connectionID: 'peek', actionID: 'glance' });
    ctx.sockets.opened[0]?.push(JSON.stringify({ kind: 'preview', generation: 1 }));
  });

  await waitFor(() => {
    expect(ctx.viewers.started).toHaveLength(1);
  });

  act(() => {
    ctx.page.hide();
    ctx.page.show();
  });

  rendered.unmount();

  expect({
    requests: ctx.sockets.opened.map((socket) => socket.input),
    closed: ctx.sockets.opened.map((socket) => socket.isClosed()),
    stopped: ctx.viewers.started[0]?.isStopped(),
  }).toStrictEqual({
    requests: [{ preview: true }, { preview: true }],
    closed: [true, true],
    stopped: true,
  });
});

test('it leaves a refused preview closed when you come back', async () => {
  const ctx = setupTest();
  const rendered = ctx.renderGlance(() => Promise.resolve(ctx.viewers.startViewer));

  await waitFor(() => {
    expect(ctx.sockets.opened).toHaveLength(1);
  });

  act(() => {
    ctx.sockets.opened[0]?.answer({
      kind: 'denied',
      actionID: 'glance',
      reason: { text: 'studio is closed', credits: [] },
    });

    ctx.page.hide();
    ctx.page.show();
  });

  expect(rendered.getByRole('status').textContent).toContain('studio is closed');
  expect(ctx.sockets.opened.map((socket) => socket.input)).toStrictEqual([{ preview: true }]);
});

test('it does not repeat an approval request on a visibility change', async () => {
  const ctx = setupTest();
  const rendered = ctx.renderGlance(() => Promise.resolve(ctx.viewers.startViewer));

  await waitFor(() => {
    expect(ctx.sockets.opened).toHaveLength(1);
  });

  act(() => {
    ctx.page.show();

    ctx.sockets.opened[0]?.answer({
      kind: 'asked',
      actionID: 'peek',
      questionID: 'one',
      shortID: 'q1',
    });

    ctx.page.hide();
    ctx.page.show();
  });

  expect(rendered.getByRole('status')).toHaveTextContent('waits for your approval');
  expect(ctx.sockets.opened.map((socket) => socket.input)).toStrictEqual([{ preview: true }]);
});

test('it ignores the viewer that finishes loading after the preview ends', async () => {
  const ctx = setupTest();
  const loaded = Promise.withResolvers<StartViewer>();
  const rendered = ctx.renderGlance(() => loaded.promise);

  await waitFor(() => {
    expect(ctx.sockets.opened).toHaveLength(1);
  });

  await act(async () => {
    ctx.sockets.opened[0]?.accept({ connectionID: 'peek', actionID: 'glance' });
    ctx.sockets.opened[0]?.push(JSON.stringify({ kind: 'preview', generation: 1 }));
    ctx.sockets.opened[0]?.push(JSON.stringify({ kind: 'idle' }));
    loaded.resolve(ctx.viewers.startViewer);

    await loaded.promise;
  });

  expect(ctx.viewers.started).toHaveLength(0);
  expect(rendered.getByRole('button', { name: 'Watch live' })).toBeEnabled();
});

test('it offers a deliberate watch when the existing guest cannot preview', async () => {
  const ctx = setupTest();
  const rendered = ctx.renderGlance(() => Promise.resolve(ctx.viewers.startViewer));

  await waitFor(() => {
    expect(ctx.sockets.opened).toHaveLength(1);
  });

  act(() => {
    ctx.sockets.opened[0]?.accept({ connectionID: 'peek', actionID: 'glance' });
    ctx.sockets.opened[0]?.push(JSON.stringify({ kind: 'failed' }));
    ctx.sockets.opened[0]?.drop(1000);
  });

  expect(rendered.getByRole('status')).toHaveTextContent('Preview unavailable.');
  expect(rendered.getByRole('button', { name: 'Watch live' })).toBeEnabled();
  expect(ctx.sockets.opened.map((socket) => socket.input)).toStrictEqual([{ preview: true }]);
});

test('it acknowledges the replacement preview only after the previous viewer stops sending', async () => {
  const ctx = setupTest();

  ctx.renderGlance(() => Promise.resolve(ctx.viewers.startViewer));

  await waitFor(() => {
    expect(ctx.sockets.opened).toHaveLength(1);
  });

  const [socket] = ctx.sockets.opened;
  const first = JSON.stringify({ kind: 'preview', generation: 1 });
  const second = JSON.stringify({ kind: 'preview', generation: 2 });

  act(() => {
    socket?.accept({ connectionID: 'peek', actionID: 'glance' });
    socket?.push(first);
  });

  await waitFor(() => {
    expect(ctx.viewers.started).toHaveLength(1);
  });

  act(() => {
    ctx.viewers.started[0]?.events.send(new Uint8Array([1]));
    socket?.push(second);
  });

  await waitFor(() => {
    expect(ctx.viewers.started).toHaveLength(2);
  });

  act(() => {
    ctx.viewers.started[0]?.events.send(new Uint8Array([3]));
    ctx.viewers.started[0]?.events.onBroken();
    ctx.viewers.started[1]?.events.send(new Uint8Array([2]));
  });

  expect({
    closed: socket?.isClosed(),
    sent: socket?.sent,
    stopped: ctx.viewers.started.map((viewer) => viewer.isStopped()),
  }).toStrictEqual({
    closed: false,
    sent: [first, new Uint8Array([1]), second, new Uint8Array([2])],
    stopped: [true, false],
  });
});

test('it keeps the missing desktop visible after a successful availability check closes', async () => {
  const ctx = setupTest();
  const rendered = ctx.renderGlance(() => Promise.resolve(ctx.viewers.startViewer));

  await waitFor(() => {
    expect(ctx.sockets.opened).toHaveLength(1);
  });

  act(() => {
    const [socket] = ctx.sockets.opened;

    socket?.accept({ connectionID: 'peek', actionID: 'glance' });
    socket?.push(JSON.stringify({ kind: 'unavailable' }));
    socket?.drop(1000);
    ctx.page.hide();
    ctx.page.show();
  });

  expect(rendered.getByRole('status')).toHaveTextContent(
    'No computer. Set up a sandbox host to add one.',
  );

  expect(rendered.queryByRole('button')).toBeNull();
  expect(ctx.sockets.opened).toHaveLength(1);
  expect(ctx.viewers.started).toHaveLength(0);
});
