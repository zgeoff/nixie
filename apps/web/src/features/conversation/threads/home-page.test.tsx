import { expect, test } from 'bun:test';
import {
  RouterProvider,
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
} from '@tanstack/react-router';
import { waitFor } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { buildStubNixie } from '../../../system/test-utils/build-stub-nixie.ts';
import { render } from '../../../system/test-utils/render.tsx';
import { HomePage } from './home-page.tsx';

// The page at '/', in a router whose other paths show nothing, so the test reads where it went.
function setupTest() {
  const stub = buildStubNixie({
    'conversation.list': {
      items: [
        {
          threadID: 'loft',
          subject: 'Loft drawings',
          heartbeatMinutes: null,
          participants: [],
          membershipVersion: 1,
          messageID: null,
        },
      ],
      next: null,
    },
    'conversation.read-thread': {
      thread: {
        threadID: 'orchard',
        subject: 'Orchard layout',
        heartbeatMinutes: null,
        participants: [],
        membershipVersion: 1,
      },
      messages: [],
      next: null,
    },
  });

  const root = createRootRoute();

  const router = createRouter({
    history: createMemoryHistory({ initialEntries: ['/'] }),
    routeTree: root.addChildren([
      createRoute({ getParentRoute: () => root, path: '/', component: HomePage }),
      createRoute({ getParentRoute: () => root, path: '$', component: () => null }),
    ]),
  });

  return {
    stub,
    router,
    user: userEvent.setup(),
    open: () => render(<RouterProvider router={router} />, { nixie: stub.nixie }),
  };
}

test('it replaces itself with the thread last open on this device', async () => {
  const ctx = setupTest();

  ctx.stub.nixie.storage.write('nixie:last-thread:actor-you', 'orchard');
  ctx.open();

  await waitFor(() => {
    expect(ctx.router.state.location.pathname).toBe('/threads/orchard');
  });

  expect(ctx.router.history.length).toBe(1);
});

test('it opens the newest thread when this device has opened none', async () => {
  const ctx = setupTest();

  ctx.open();

  await waitFor(() => {
    expect(ctx.router.state.location.pathname).toBe('/threads/loft');
  });
});

test('it opens a new thread when there is none', async () => {
  const ctx = setupTest();

  ctx.stub.updateValue('conversation.list', { items: [], next: null });
  ctx.open();

  await waitFor(() => {
    expect(ctx.router.state.location.pathname).toBe('/threads/new');
  });
});

test('it forgets a last thread that nixie does not have, and opens the newest', async () => {
  const ctx = setupTest();

  ctx.stub.nixie.storage.write('nixie:last-thread:actor-you', 'orchard');

  ctx.stub.updateResult('conversation.read-thread', {
    kind: 'refused',
    actionID: 'action-1',
    refusal: { kind: 'unknown-thread' },
    sentence: 'No thread has this ID.',
  });

  ctx.open();

  await waitFor(() => {
    expect(ctx.router.state.location.pathname).toBe('/threads/loft');
  });

  expect(ctx.stub.nixie.storage.read('nixie:last-thread:actor-you')).toBeNull();
});

test('it keeps a last thread it cannot read for another reason, and opens its page', async () => {
  const ctx = setupTest();

  ctx.stub.nixie.storage.write('nixie:last-thread:actor-you', 'orchard');

  ctx.stub.updateResult('conversation.read-thread', {
    kind: 'failed',
    actionID: 'action-1',
    reason: 'the disk is full',
  });

  ctx.open();

  await waitFor(() => {
    expect(ctx.router.state.location.pathname).toBe('/threads/orchard');
  });

  expect(ctx.stub.nixie.storage.read('nixie:last-thread:actor-you')).toBe('orchard');
});

test('it says that the threads did not load, and opens one once a later try works', async () => {
  const ctx = setupTest();

  ctx.stub.updateResult('conversation.list', {
    kind: 'failed',
    actionID: 'action-1',
    reason: 'the disk is full',
  });

  const rendered = ctx.open();

  const alert = await rendered.findByRole('alert');

  expect(alert).toHaveTextContent(/^The threads did not load\./u);
  expect(ctx.router.state.location.pathname).toBe('/');

  ctx.stub.updateValue('conversation.list', { items: [], next: null });

  await ctx.user.click(rendered.getByRole('button', { name: 'Try again' }));

  await waitFor(() => {
    expect(ctx.router.state.location.pathname).toBe('/threads/new');
  });
});
