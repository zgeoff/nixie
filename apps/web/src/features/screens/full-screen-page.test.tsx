import { expect, jest, onTestFinished, test } from 'bun:test';
import type { ScreenMessage } from '@heynixie/screen-page';
import { ORPCError } from '@orpc/client';
import {
  RouterProvider,
  createMemoryHistory,
  createRootRoute,
  createRouter,
} from '@tanstack/react-router';
import { act, fireEvent, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import invariant from 'tiny-invariant';
import { SignOutContext } from '../../system/session/sign-out-context.ts';
import { buildStubNixie } from '../../system/test-utils/build-stub-nixie.ts';
import { buildStubSockets } from '../../system/test-utils/build-stub-sockets.ts';
import { render } from '../../system/test-utils/render.tsx';
import { FullScreenPage } from './full-screen-page.tsx';
import { screensModule } from './screens-module.tsx';
import { ScreensProvider } from './screens-provider.tsx';
import { buildMockScene } from './test-utils/build-mock-scene.ts';

function setupTest() {
  const stub = buildStubNixie({ 'screens.switch': { isOn: true } });
  const sockets = buildStubSockets<'screens.view'>();
  const left = { signOuts: 0, isRefused: false };

  const signOut = () => {
    left.signOuts += 1;

    return left.isRefused
      ? Promise.reject(new ORPCError('INTERNAL_SERVER_ERROR'))
      : Promise.resolve();
  };

  return {
    stub,
    left,
    user: userEvent.setup(),
    show: (onClose: (() => void) | null = null) => {
      const rendered = render(
        <SignOutContext value={signOut}>
          <ScreensProvider onSignedOut={() => {}}>
            <FullScreenPage onClose={onClose} />
          </ScreensProvider>
        </SignOutContext>,
        { nixie: { ...stub.nixie, openSocket: sockets.openSocket } },
      );

      const socket = sockets.opened.at(-1);

      invariant(socket !== undefined, 'the page opened a socket');

      return {
        rendered,
        disconnect: () => {
          act(() => {
            socket.drop(1006);
          });
        },
        open: (message: ScreenMessage) => {
          act(() => {
            socket.accept({ screenID: 'scn_hall' });
            socket.push(JSON.stringify(message));
          });
        },
      };
    },
  };
}

test('it says that it connects until nixie sends what the screen shows', () => {
  const ctx = setupTest();
  const shown = ctx.show();

  expect(shown.rendered.getByRole('status').textContent).toBe('Connecting to nixie…');
});

test('it opens with its screen off, and lets you switch it on', async () => {
  const ctx = setupTest();
  const shown = ctx.show();

  shown.open({ kind: 'scene', scene: buildMockScene({ isOn: false }) });

  await ctx.user.click(shown.rendered.getByRole('button', { name: 'Switch on screen' }));

  expect({
    heading: shown.rendered.getByRole('heading').textContent,
    calls: ctx.stub.calls,
  }).toMatchObject({
    heading: 'Hall tablet',
    calls: [{ operation: 'screens.switch', input: { isOn: true } }],
  });
});

test('it hides its buttons until a pointer moves', () => {
  const ctx = setupTest();
  const shown = ctx.show(() => {});

  shown.open({ kind: 'scene', scene: buildMockScene() });

  const isHidden = shown.rendered.queryByRole('button', { name: 'Switch off screen' }) === null;

  act(() => {
    globalThis.dispatchEvent(new Event('pointermove'));
  });

  expect({
    isHidden,
    buttons: shown.rendered.getAllByRole('button').map((button) => button.textContent),
  }).toStrictEqual({ isHidden: true, buttons: ['Close', 'Switch off screen', 'Sign out'] });
});

test('it keeps showing that the screen did not switch once its buttons would hide', async () => {
  const ctx = setupTest();
  const shown = ctx.show();

  ctx.stub.updateResult('screens.switch', { kind: 'invalid', issues: [] });
  shown.open({ kind: 'scene', scene: buildMockScene() });
  jest.useFakeTimers();

  onTestFinished(() => {
    jest.useRealTimers();
  });

  act(() => {
    globalThis.dispatchEvent(new Event('pointermove'));
  });

  fireEvent.click(shown.rendered.getByRole('button', { name: 'Switch off screen' }));

  await shown.rendered.findByRole('alert');

  act(() => {
    jest.advanceTimersByTime(4100);
  });

  expect(shown.rendered.getByRole('alert').textContent).toStartWith('The screen did not switch.');
});

test('it says that the screen is still signed in when the sign-out failed', async () => {
  const ctx = setupTest();
  const shown = ctx.show();

  ctx.left.isRefused = true;

  shown.open({ kind: 'scene', scene: buildMockScene({ isOn: false }) });

  await ctx.user.click(shown.rendered.getByRole('button', { name: 'Sign out' }));

  expect(ctx.left.signOuts).toBe(0);
  expect(shown.rendered.getByRole('button', { name: 'Stay signed in' })).toHaveFocus();

  await ctx.user.click(shown.rendered.getByRole('button', { name: 'Sign out now' }));

  await waitFor(() => {
    expect(shown.rendered.getByRole('alert').textContent).toStartWith(
      'This screen is still signed in.',
    );
  });
});

test('it reveals the controls to a keyboard without offering a wall a way into the app', async () => {
  const ctx = setupTest();
  const shown = ctx.show();

  shown.open({ kind: 'scene', scene: buildMockScene() });

  await ctx.user.tab();

  expect(shown.rendered.getByRole('button', { name: 'Switch off screen' })).toHaveFocus();
  expect(shown.rendered.queryByRole('button', { name: 'Close' })).toBeNull();
});

test('it warns that the wall is showing the last scene when disconnected', () => {
  const ctx = setupTest();
  const shown = ctx.show();

  shown.open({
    kind: 'scene',
    scene: buildMockScene({ idle: [{ kind: 'markdown', text: '# Low tide' }] }),
  });

  shown.disconnect();

  expect(shown.rendered.getByRole('status')).toHaveTextContent('Connecting to nixie…');
  expect(shown.rendered.getByRole('heading')).toHaveTextContent('Low tide');
});

test('it closes a full window onto this browser’s screen', async () => {
  const ctx = setupTest();
  const root = createRootRoute();

  const router = createRouter({
    history: createMemoryHistory({ initialEntries: ['/screen'] }),
    routeTree: root.addChildren(screensModule.routes?.(root) ?? []),
  });

  const sockets = buildStubSockets<'screens.view'>();

  const page = render(
    <SignOutContext value={async () => {}}>
      <ScreensProvider onSignedOut={() => {}}>
        <RouterProvider router={router} />
      </ScreensProvider>
    </SignOutContext>,
    { nixie: { ...ctx.stub.nixie, openSocket: sockets.openSocket } },
  );

  const close = await page.findByRole('button', { name: 'Close' });

  await ctx.user.click(close);

  await waitFor(() => {
    expect(router.state.location.pathname).toBe('/my-screen');
  });

  expect(page.getByRole('link', { name: 'Full window' })).toHaveAttribute('href', '/screen');
});
