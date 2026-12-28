import { expect, test } from 'bun:test';
import { createMemoryHistory, createRootRoute, createRouter } from '@tanstack/react-router';
import { conversationModule } from './conversation-module.tsx';

// The module's routes, loaded at an address with no page drawn.
function setupTest(path: string) {
  const rootRoute = createRootRoute();

  const router = createRouter({
    history: createMemoryHistory({ initialEntries: [path] }),
    routeTree: rootRoute.addChildren([...(conversationModule.routes?.(rootRoute) ?? [])]),
  });

  return { router };
}

test('it opens the alias of the main conversation on the conversation’s own page', async () => {
  const ctx = setupTest('/threads/conversation?message=msg-1');

  await ctx.router.load();

  expect(ctx.router.state.location.href).toBe('/?message=msg-1');
});

test('it keeps any other thread on a thread’s page', async () => {
  const ctx = setupTest('/threads/thread-1');

  await ctx.router.load();

  expect(ctx.router.state.location.href).toBe('/threads/thread-1');
});
