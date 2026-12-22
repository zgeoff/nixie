import { expect, test } from 'bun:test';
import {
  RouterProvider,
  createMemoryHistory,
  createRootRoute,
  createRouter,
} from '@tanstack/react-router';
import { act } from '@testing-library/react';
import { createFakeClock } from '@zgeoff/testing/clock';
import { createFullSession } from '../test-utils/create-full-session';
import { store } from '../test-utils/mocks/store';
import { render } from '../test-utils/render';
import { ClientLockContext } from './client-lock-context';
import { ClientLockProvider } from './client-lock-provider';

async function setupTest() {
  const session = await createFullSession();

  const rootRoute = createRootRoute({
    component: () => (
      <ClientLockProvider>
        <ClientLockContext.Consumer>
          {(lock) => <p aria-label="Lock phase">{lock?.phase}</p>}
        </ClientLockContext.Consumer>
      </ClientLockProvider>
    ),
  });

  return {
    writeIdleUntil: (idleUntilMs: number) =>
      store.sessions.update(session, {
        data(draft) {
          draft.idleMs = 60_000;
          draft.idleUntilMs = idleUntilMs;
        },
      }),
    mount: (clock: ReturnType<typeof createFakeClock>) =>
      render(
        <RouterProvider
          router={createRouter({
            history: createMemoryHistory({ initialEntries: ['/'] }),
            routeTree: rootRoute,
          })}
        />,
        { clock },
      ),
  };
}

test('it covers the page once the idle time passes on the clock of the page', async () => {
  const ctx = await setupTest();

  const clock = createFakeClock({ startMs: 1_900_000_000_000 });

  await ctx.writeIdleUntil(Date.now() + 60_000);

  const rendered = ctx.mount(clock);

  await rendered.findByText('open');

  act(() => {
    clock.advance(60_001);
  });

  expect(rendered.getByLabelText('Lock phase')).toHaveTextContent('checking');
});
