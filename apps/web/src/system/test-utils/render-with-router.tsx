import type { AnyRouter } from '@tanstack/react-router';
import {
  RouterProvider,
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
} from '@tanstack/react-router';
import type { RenderResult } from '@testing-library/react';
import type { ReactElement } from 'react';
import type { RenderOptions } from './render.tsx';
import { render } from './render.tsx';

export interface RenderWithRouterOptions extends RenderOptions {
  // What the page shows at each path that the test goes to.
  readonly routes?: Readonly<Record<string, ReactElement>>;
}

export interface RenderWithRouterResult extends RenderResult {
  readonly router: AnyRouter;
}

// Renders what a signed-in page holds, with a router that starts at `/`. The element under test
// shows on every path the test gives no route for.
export function renderWithRouter(
  ui: ReactElement,
  options: RenderWithRouterOptions,
): RenderWithRouterResult {
  const rootRoute = createRootRoute();

  const routes = Object.entries({ '/': ui, $: ui, ...options.routes }).map(([path, element]) =>
    createRoute({ getParentRoute: () => rootRoute, path, component: () => element }),
  );

  const router = createRouter({
    history: createMemoryHistory({ initialEntries: ['/'] }),
    routeTree: rootRoute.addChildren(routes),
  });

  return { ...render(<RouterProvider router={router} />, options), router };
}
