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

export interface RenderWithRouterResult extends RenderResult {
  readonly router: AnyRouter;
}

// Renders what a signed-in page holds, with a router that starts at `/` and shows the element under
// test on every path.
export function renderWithRouter(ui: ReactElement, options: RenderOptions): RenderWithRouterResult {
  const rootRoute = createRootRoute();

  const routes = ['/', '$'].map((path) =>
    createRoute({ getParentRoute: () => rootRoute, path, component: () => ui }),
  );

  const router = createRouter({
    history: createMemoryHistory({ initialEntries: ['/'] }),
    routeTree: rootRoute.addChildren(routes),
  });

  return { ...render(<RouterProvider router={router} />, options), router };
}
