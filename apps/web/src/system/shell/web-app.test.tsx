import { expect, onTestFinished, spyOn, test } from 'bun:test';
import type { AnyRoute } from '@tanstack/react-router';
import { createRoute } from '@tanstack/react-router';
import { act, render, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createBrowserLock } from '../lock/create-browser-lock.ts';
import { subscribeToBrowserEvents } from '../lock/subscribe-to-browser-events.ts';
import type { SignInReturn } from '../sign-in/types.ts';
import { buildLiveStreams } from '../test-utils/build-live-streams.ts';
import { buildMockPasskey } from '../test-utils/build-mock-passkey.ts';
import { buildStubNixie } from '../test-utils/build-stub-nixie.ts';
import { themeStorageKey } from '../theme/theme-storage-key.ts';
import type { NixieClient } from '../types.ts';
import { browserTabStorage } from '../unsent/browser-tab-storage.ts';
import { startPlatformTimer } from '../utils/start-platform-timer.ts';
import { useNixieClient } from '../utils/use-nixie-client.ts';
import { WebApp } from './web-app.tsx';

interface SignpostProps {
  readonly onSignedOut: () => void;
}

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

  const nixies: NixieClient[] = [];

  const gardenModule = {
    name: 'garden',
    Notice: () => {
      nixies.push(useNixieClient());

      return null;
    },
    nav: [
      { label: 'Garden', to: '/garden' },

      { label: 'Meadow', to: '/meadow' },

      // the test's browser keeps no address, so a link stands for the one that a service sent you to
      { label: 'Return', to: '/sign-in/finish' },
    ],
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
      createRoute({
        getParentRoute: () => root,
        path: '/meadow',
        component: () => <p>Meadow over the whole window</p>,
      }),
    ],
    fullWindow: ['/meadow'],
    sessionPage: {
      sessionKind: 'signpost',
      Page: (props: SignpostProps) => (
        <button onClick={props.onSignedOut} type="button">
          The signpost
        </button>
      ),
    },
  };

  onTestFinished(() => {
    globalThis.localStorage.clear();
    globalThis.history.replaceState(null, '', '/');
  });

  return {
    clock,
    stub,
    lock,

    // the client that each page of the garden's module was given, oldest first
    nixies,
    user: userEvent.setup(),
    show: (signInReturn: SignInReturn | null = null) =>
      render(
        <WebApp
          client={client}
          lock={lock}
          modules={[gardenModule]}
          now={now}
          signInReturn={signInReturn}
        />,
      ),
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

  const wordmark = rendered.getByRole('img', { name: 'nixie' });

  expect(rendered.container.textContent).toBe(
    `${wordmark.textContent}This browser is lockedOpen with your passkeySign outLost your passkey? Sign out and enrol this browser again with a new code.`,
  );

  expect(rendered.container).not.toHaveTextContent(/Garden|What the koi eat|pellets/u);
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

test('it follows the theme of another tab even while waiting for a connection', async () => {
  const ctx = setupTest();

  onTestFinished(() => {
    globalThis.localStorage.removeItem(themeStorageKey);
    delete document.documentElement.dataset['theme'];
  });

  globalThis.localStorage.setItem(themeStorageKey, 'light');

  const gate = ctx.stub.hold('session.current');
  const rendered = ctx.show();

  gate.reject(new TypeError('Failed to fetch'));

  await rendered.findByRole('button', { name: 'Try now' });

  act(() => {
    globalThis.localStorage.setItem(themeStorageKey, 'dark');
    globalThis.dispatchEvent(new Event('storage'));
  });

  expect(document.documentElement.dataset['theme']).toBe('dark');
});

test('it offers another try, and no enrolment, while it cannot reach nixie as it opens', async () => {
  const ctx = setupTest();
  const gate = ctx.stub.hold('session.current');
  const rendered = ctx.show();

  gate.reject(new TypeError('Failed to fetch'));

  const alert = await rendered.findByRole('alert');

  const unreachable = {
    alert: alert.textContent,
    form: rendered.queryByRole('heading', { name: 'Enrol this browser' }),
  };

  ctx.stub.release('session.current');

  await ctx.user.click(rendered.getByRole('button', { name: 'Try now' }));
  await rendered.findByRole('link', { name: 'Garden' });

  expect({ unreachable, after: rendered.queryByRole('button', { name: 'Try now' }) }).toStrictEqual(
    {
      unreachable: { alert: expect.stringMatching(/^nixie could not be reached/u), form: null },
      after: null,
    },
  );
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

  ctx.stub.updateValue('devices.list-passkeys', [buildMockPasskey()]);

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
  await ctx.user.click(rendered.getByRole('button', { name: 'Sign out now' }));

  await waitFor(() => {
    expect(rendered.getByRole('heading', { name: 'Enrol this browser' })).toBeInTheDocument();
  });

  expect(ctx.stub.signOuts.count).toBe(1);
});

test('it tells what a page left running behind a lock that the session ended, once you sign out', async () => {
  const ctx = setupTest();

  // the test's browser has no database of files to clear
  const reported = spyOn(globalThis, 'reportError').mockImplementation(() => {});

  onTestFinished(() => {
    reported.mockRestore();
  });

  ctx.stub.updateValue('devices.list-passkeys', [buildMockPasskey()]);

  const rendered = ctx.show();

  const lockNow = await rendered.findByRole('button', { name: 'Lock now' });

  const signal = ctx.nixies[0]?.sessionSignal;

  ctx.stub.updateLock({ isLocked: true, lockNumber: 1 });

  await ctx.user.click(lockNow);
  await rendered.findByRole('button', { name: 'Open with your passkey' });

  const isOverAtLock = signal?.aborted;

  await ctx.user.click(rendered.getByRole('button', { name: 'Sign out' }));
  await ctx.user.click(rendered.getByRole('button', { name: 'Sign out now' }));
  await rendered.findByRole('heading', { name: 'Enrol this browser' });

  expect({ isOverAtLock, isOver: signal?.aborted }).toStrictEqual({
    isOverAtLock: false,
    isOver: true,
  });
});

test('it gives the pages of the next session a signal of their own', async () => {
  const ctx = setupTest();

  // the test's browser has no database of files to clear
  const reported = spyOn(globalThis, 'reportError').mockImplementation(() => {});

  onTestFinished(() => {
    reported.mockRestore();
  });

  const rendered = ctx.show();

  const signOut = await rendered.findByRole('button', { name: 'Sign out' });

  await ctx.user.click(signOut);
  await ctx.user.click(rendered.getByRole('button', { name: 'Sign out now' }));

  const code = await rendered.findByLabelText('Enrolment code');

  await ctx.user.type(code, 'garden-code');
  await ctx.user.click(rendered.getByRole('button', { name: 'Enrol' }));
  await rendered.findByRole('link', { name: 'Garden' });

  expect([
    ctx.nixies.at(0)?.sessionSignal.aborted,
    ctx.nixies.at(-1)?.sessionSignal.aborted,
  ]).toStrictEqual([true, false]);
});

test('it finishes a sign-in that came back to a locked browser once you open it, and then opens its page', async () => {
  const ctx = setupTest();

  ctx.stub.updateLock({ isLocked: true, lockNumber: 1 });
  ctx.stub.updateFinishedSignIn({ kind: 'finished', to: '/garden' });

  const returned = { state: 's1', code: 'c1', error: null, issuer: 'https://accounts.example' };
  const rendered = ctx.show(returned);

  await rendered.findByRole('button', { name: 'Open with your passkey' });

  const before = ctx.stub.returns.length;

  // as another tab does with your passkey
  await ctx.stub.nixie.client.session.unlock({ lockNumber: 1, evidence: null });

  ctx.lock.check();

  const link = await rendered.findByRole('link', { name: 'Return' });

  await ctx.user.click(link);
  await rendered.findByRole('textbox', { name: 'What the koi eat' });

  expect({ before, returns: ctx.stub.returns }).toStrictEqual({ before: 0, returns: [returned] });
});

test('it shows a session of another kind its one page, and asks nixie for nothing else', async () => {
  const ctx = setupTest();

  ctx.stub.updateSession('session-signpost', 'signpost');

  const rendered = ctx.show();

  const page = await rendered.findByRole('button', { name: 'The signpost' });

  const links = rendered.queryAllByRole('link');

  await ctx.user.click(page);

  const notice = await rendered.findByText('This screen was signed out.');

  expect({ links, calls: ctx.stub.calls, isGone: notice.isConnected }).toStrictEqual({
    links: [],
    calls: [],
    isGone: true,
  });
});

test('it shows a page that fills the window with no bar around it', async () => {
  const ctx = setupTest();
  const rendered = ctx.show();

  const link = await rendered.findByRole('link', { name: 'Meadow' });

  await ctx.user.click(link);
  await rendered.findByText('Meadow over the whole window');

  expect(rendered.queryAllByRole('link')).toStrictEqual([]);
});
