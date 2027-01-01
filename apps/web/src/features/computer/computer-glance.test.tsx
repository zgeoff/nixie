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

    const button = await rendered.findByRole('button', { name: 'Show computer' });

    fireEvent.click(button);

    await waitFor(() => {
      expect(sockets.opened).toHaveLength(1);
    });

    return rendered;
  };

  return { page, renderGlance, show, sockets, viewers };
}

test('it offers the full page without loading or connecting to the computer', async () => {
  const ctx = setupTest();
  const loads: string[] = [];

  const rendered = ctx.renderGlance(() => {
    loads.push('viewer');

    return Promise.resolve(ctx.viewers.startViewer);
  });

  const link = await rendered.findByRole('link', { name: 'Full view' });

  expect({ href: link.getAttribute('href'), loads, opened: ctx.sockets.opened }).toStrictEqual({
    href: '/computer',
    loads: [],
    opened: [],
  });
});

test('it watches without forwarding input and closes the viewer when hidden', async () => {
  const ctx = setupTest();

  const rendered = await ctx.show();

  const [socket] = ctx.sockets.opened;

  act(() => {
    socket?.accept({ connectionID: 'window', actionID: 'watch' });
    ctx.viewers.started[0]?.events.onShown();
    socket?.push(JSON.stringify({ kind: 'control', holder: 'here' }));
    socket?.push(new Uint8Array([1, 2]).buffer);
  });

  const [viewer] = ctx.viewers.started;

  fireEvent.click(rendered.getByRole('button', { name: 'Hide computer' }));

  expect({
    frames: viewer?.received,
    sentInput: viewer?.inputs.includes(true),
    stopped: viewer?.isStopped(),
    closed: socket?.isClosed(),
  }).toStrictEqual({ frames: [[1, 2]], sentInput: false, stopped: true, closed: true });
});

test('it closes a background preview and waits for you to show it again', async () => {
  const ctx = setupTest();

  const rendered = await ctx.show();

  act(() => {
    ctx.page.hide();
    ctx.page.show();
  });

  expect({
    closed: ctx.sockets.opened.map((socket) => socket.isClosed()),
    label: rendered.getByRole('button').textContent,
  }).toStrictEqual({ closed: [true], label: 'Show computer' });
});

test('it shows the refusal instead of a blank screen', async () => {
  const ctx = setupTest();

  const rendered = await ctx.show();

  act(() => {
    ctx.sockets.opened[0]?.answer({
      kind: 'denied',
      actionID: 'watch',
      reason: { text: 'studio is closed', credits: [] },
    });
  });

  expect(rendered.getByRole('status').textContent).toContain('studio is closed');
});

test('it keeps the socket closed if the viewer fails to load', async () => {
  const ctx = setupTest();
  const rendered = ctx.renderGlance(() => Promise.reject(new Error('viewer unavailable')));

  const show = await rendered.findByRole('button', { name: 'Show computer' });

  fireEvent.click(show);

  const failure = await rendered.findByText(/The viewer didn’t load/u);

  expect({ visible: failure.isConnected, opened: ctx.sockets.opened }).toStrictEqual({
    visible: true,
    opened: [],
  });
});

test('it tries the viewer again without reloading the conversation', async () => {
  const ctx = setupTest();
  const user = userEvent.setup();

  const load = mock(() => Promise.resolve(ctx.viewers.startViewer)).mockRejectedValueOnce(
    new Error('unavailable'),
  );

  const rendered = ctx.renderGlance(load);

  const show = await rendered.findByRole('button', { name: 'Show computer' });

  await user.click(show);
  await rendered.findByText(/The viewer didn’t load/u);

  expect(ctx.sockets.opened).toHaveLength(0);

  await user.click(rendered.getByRole('button', { name: 'Try again' }));

  await waitFor(() => {
    expect(ctx.sockets.opened).toHaveLength(1);
  });

  expect(load).toHaveBeenCalledTimes(2);
});
