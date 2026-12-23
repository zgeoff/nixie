import { expect, onTestFinished, spyOn, test } from 'bun:test';
import type { AnyRoute } from '@tanstack/react-router';
import { createRoute } from '@tanstack/react-router';
import { act, render, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createBrowserLock } from '../lock/create-browser-lock.ts';
import { subscribeToBrowserEvents } from '../lock/subscribe-to-browser-events.ts';
import { buildLiveStreams } from '../test-utils/build-live-streams.ts';
import { buildStubNixie } from '../test-utils/build-stub-nixie.ts';
import { browserTabStorage } from '../unsent/browser-tab-storage.ts';
import { startPlatformTimer } from '../utils/start-platform-timer.ts';
import { WebApp } from './web-app.tsx';

function setupTest() {
  const clock = { nowMs: 1_800_000_000_000 };

  const stub = buildStubNixie({
    'kernel.questions': [],
    'kernel.status': { holds: [], failing: [], leftOut: [], refusedPlaces: [] },
    'devices.lock': null,
  });

  const client = { ...stub.nixie.client, follow: buildLiveStreams().clientFollow };
  const now = (): number => clock.nowMs;

  const lock = createBrowserLock({
    client,
    now,
    startTimer: startPlatformTimer,
    storage: browserTabStorage,
    subscribeToEvents: subscribeToBrowserEvents,
  });

  const gardenModule = {
    name: 'garden',
    nav: [{ label: 'Garden', to: '/garden' }],
    routes: (root: AnyRoute): readonly AnyRoute[] => [
      createRoute({
        getParentRoute: () => root,
        path: '/garden',
        component: () => (
          <label>
            What the koi eat
            <input />
          </label>
        ),
      }),
    ],
  };

  onTestFinished(() => {
    globalThis.localStorage.clear();
    globalThis.history.replaceState(null, '', '/');
  });

  return {
    clock,
    stub,
    lock,
    user: userEvent.setup(),
    show: () => render(<WebApp client={client} lock={lock} modules={[gardenModule]} now={now} />),
    leave: () => {
      act(() => {
        globalThis.dispatchEvent(new Event('pagehide'));
      });
    },
    comeBack: () => {
      act(() => {
        globalThis.dispatchEvent(new Event('pageshow'));
      });
    },
  };
}

test('it shows the cover and none of the page when you go back to it after the deadline', async () => {
  const ctx = setupTest();

  ctx.stub.updateLock({ lockNumber: 1, afterMinutes: 1, locksAtMs: 60_000 });

  const rendered = ctx.show();

  const link = await rendered.findByRole('link', { name: 'Garden' });

  await ctx.user.click(link);

  const field = await rendered.findByRole('textbox', { name: 'What the koi eat' });

  await ctx.user.type(field, 'pellets');

  ctx.leave();

  ctx.clock.nowMs += 120_000;

  ctx.stub.updateLock({ isLocked: true, locksAtMs: null });
  ctx.comeBack();

  expect(rendered.container.textContent).toBe(
    'This browser is lockedOpen with your passkeySign out',
  );

  expect(field).not.toBeInTheDocument();
});

test('it keeps form input when the user switches back before the deadline', async () => {
  const ctx = setupTest();

  ctx.stub.updateLock({ lockNumber: 1, afterMinutes: 5, locksAtMs: 300_000 });

  const rendered = ctx.show();

  const link = await rendered.findByRole('link', { name: 'Garden' });

  await ctx.user.click(link);

  const field = await rendered.findByRole('textbox', { name: 'What the koi eat' });

  await ctx.user.type(field, 'pellets');

  ctx.leave();

  const covered = rendered.getByRole('heading', { name: 'This browser is locked' });
  const isInert = field.closest('[inert]') !== null;

  ctx.comeBack();

  expect(isInert).toBeTrue();
  expect(covered).not.toBeInTheDocument();
  expect(field).toBeInTheDocument();
  expect(field).toHaveValue('pellets');
  expect(field.closest('[inert]')).toBeNull();
});

test('it asks nothing but its session when it opens in a locked browser', async () => {
  const ctx = setupTest();

  ctx.stub.updateLock({ isLocked: true, lockNumber: 1 });

  const rendered = ctx.show();

  await rendered.findByRole('button', { name: 'Open with your passkey' });

  expect({ calls: ctx.stub.calls, lists: ctx.stub.lists.count }).toStrictEqual({
    calls: [],
    lists: 0,
  });
});

test('it starts the pages afresh once the lock opens', async () => {
  const ctx = setupTest();
  const rendered = ctx.show();

  const link = await rendered.findByRole('link', { name: 'Garden' });

  await ctx.user.click(link);

  const field = await rendered.findByRole('textbox', { name: 'What the koi eat' });

  await ctx.user.type(field, 'pellets');

  ctx.stub.updateLock({ isLocked: true, lockNumber: 1 });

  await ctx.user.click(rendered.getByRole('button', { name: 'Lock now' }));
  await rendered.findByRole('button', { name: 'Open with your passkey' });

  // as another tab does with your passkey
  await ctx.stub.nixie.client.session.unlock({ lockNumber: 1, evidence: null });

  ctx.lock.check();

  // the test's browser keeps no address
  const again = await rendered.findByRole('link', { name: 'Garden' });

  await ctx.user.click(again);

  const fresh = await rendered.findByRole('textbox', { name: 'What the koi eat' });

  expect(fresh).toHaveValue('');
});

test('it goes to the sign-in form when you sign out of a locked browser', async () => {
  const ctx = setupTest();

  // the test's browser has no database of files to clear
  const reported = spyOn(globalThis, 'reportError').mockImplementation(() => {});

  onTestFinished(() => {
    reported.mockRestore();
  });

  ctx.stub.updateLock({ isLocked: true, lockNumber: 1 });

  const rendered = ctx.show();

  const button = await rendered.findByRole('button', { name: 'Sign out' });

  await ctx.user.click(button);

  await waitFor(() => {
    expect(rendered.getByRole('heading', { name: 'Enrol this browser' })).toBeInTheDocument();
  });

  expect(ctx.stub.signOuts.count).toBe(1);
});
