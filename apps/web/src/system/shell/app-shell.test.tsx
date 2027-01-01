import { expect, mock, onTestFinished, spyOn, test } from 'bun:test';
import { waitFor, within } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { LiveProvider } from '../live/live-provider.tsx';
import { buildLiveStreams } from '../test-utils/build-live-streams.ts';
import { buildMockPasskey } from '../test-utils/build-mock-passkey.ts';
import { buildStubNixie } from '../test-utils/build-stub-nixie.ts';
import { renderWithRouter } from '../test-utils/render-with-router.tsx';
import { UnsentProvider } from '../unsent/unsent-provider.tsx';
import { AppShell } from './app-shell.tsx';

function setupTest() {
  const signOut = mock(() => Promise.resolve());

  const stub = buildStubNixie({
    'devices.list-passkeys': [buildMockPasskey()],
    'kernel.pause': null,
    'kernel.status': { holds: [], failing: [], leftOut: [], refusedPlaces: [] },
  });

  return {
    signOut,
    stub,
    user: userEvent.setup(),
    render: (grouped = false) =>
      renderWithRouter(
        <LiveProvider onRefused={() => {}}>
          <UnsentProvider onSignedOut={() => {}} sessionID="session-1">
            <AppShell popup={null} signOut={signOut}>
              The page
            </AppShell>
          </UnsentProvider>
        </LiveProvider>,
        {
          modules: [
            {
              ...(grouped ? { area: 'Yap' as const, nav: [{ to: '/', label: 'Home' }] } : {}),
              name: 'calls',
              Glance: () => <section>Two calls today</section>,
              describeLock: () => Promise.resolve('Your call ends.'),
            },
          ],
          nixie: {
            ...stub.nixie,
            client: { ...stub.nixie.client, follow: buildLiveStreams().clientFollow },
          },
        },
      ),
  };
}

test('it keeps the work window closed until asked even on a wide conversation', async () => {
  const ctx = setupTest();
  const wide = globalThis.matchMedia('all');
  const media = spyOn(globalThis, 'matchMedia').mockReturnValue(wide);

  onTestFinished(() => {
    media.mockRestore();
  });

  const rendered = ctx.render(true);

  await rendered.findByText('The page');

  expect(rendered.queryByText('Two calls today')).toBeNull();

  const button = rendered.getByRole('button', { name: 'Show what nixie is doing' });

  await ctx.user.click(button);

  const panel = await rendered.findByRole('dialog', { name: 'What nixie is doing' });

  expect(within(panel).getByText('Two calls today')).toBeVisible();

  await ctx.user.click(within(panel).getByRole('button', { name: 'Close what nixie is doing' }));

  expect(rendered.queryByText('Two calls today')).toBeNull();
  expect(button).toHaveAttribute('aria-expanded', 'false');
});

test('it closes the menu and asks about unsent messages when you sign out from it', async () => {
  const ctx = setupTest();

  ctx.stub.nixie.storage.write(
    'nixie.unsent.message.press-1',
    JSON.stringify({
      clientActionID: 'press-1',
      operation: 'conversation.post',
      text: 'Water the ferns.',
      sessionID: 'session-2',
      writtenAtMs: 1_800_000_000_000,
    }),
  );

  const rendered = ctx.render();

  const menu = await rendered.findByRole('button', { name: 'Menu' });

  await ctx.user.click(menu);

  const drawer = within(rendered.getByRole('dialog', { name: 'Menu' }));

  await ctx.user.click(drawer.getByRole('button', { name: 'Sign out' }));
  await rendered.findByRole('group', { name: 'Sign out' });

  expect({
    signOuts: ctx.signOut.mock.calls.length,
    isMenuOpen: rendered.queryByRole('dialog', { name: 'Menu' }) !== null,
  }).toStrictEqual({ signOuts: 0, isMenuOpen: false });
});

test('it pauses nixie from the menu and closes it', async () => {
  const ctx = setupTest();
  const rendered = ctx.render();

  const menu = await rendered.findByRole('button', { name: 'Menu' });

  await ctx.user.click(menu);

  const drawer = within(rendered.getByRole('dialog', { name: 'Menu' }));

  const pause = await drawer.findByRole('button', { name: 'Pause nixie' });

  await ctx.user.click(pause);

  await waitFor(() => {
    expect(rendered.queryByRole('dialog', { name: 'Menu' })).toBeNull();
  });

  expect(ctx.stub.calls.map((call) => call.operation)).toContain('kernel.pause');
});

test('it still says the menu is open after you keep the browser unlocked', async () => {
  const ctx = setupTest();
  const rendered = ctx.render();

  const menu = await rendered.findByRole('button', { name: 'Menu' });

  await ctx.user.click(menu);

  const drawer = within(rendered.getByRole('dialog', { name: 'Menu' }));

  const lockNow = await drawer.findByRole('button', { name: 'Lock now' });

  await ctx.user.click(lockNow);

  const keep = await rendered.findByRole('button', { name: 'Keep it open' });

  await ctx.user.click(keep);

  await waitFor(() => {
    expect(rendered.queryByRole('dialog', { name: 'Lock this browser' })).toBeNull();
  });

  expect(menu).toHaveAttribute('aria-expanded', 'true');
});

test('it keeps session controls separate from the grouped navigation', async () => {
  const ctx = setupTest();
  const rendered = ctx.render(true);

  const controls = await rendered.findByRole('button', { name: 'Session controls' });

  await ctx.user.click(controls);

  const session = within(rendered.getByRole('dialog', { name: 'Session controls' }));

  const pause = await session.findByRole('button', { name: 'Pause nixie' });

  expect(rendered.getByRole('button', { name: 'Pause nixie' })).toBe(pause);

  expect({
    menu: rendered.queryByRole('button', { name: 'Menu' }),
    destinations: session.queryAllByRole('link').length,
    theme: session.getByRole('combobox', { name: 'Theme' }).tagName,
    signOut: session.getByRole('button', { name: 'Sign out' }).tagName,
  }).toStrictEqual({ menu: null, destinations: 0, theme: 'SELECT', signOut: 'BUTTON' });
});
