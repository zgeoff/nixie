import { buildQueryUtils } from '@heynixie/contract';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { RouterProvider, createMemoryHistory, createRouter } from '@tanstack/react-router';
import type { RenderResult, queries } from '@testing-library/react';
import { render } from '@testing-library/react';
import { systemClock } from '@zgeoff/std';
import { buildBrowserClient } from '../client/build-browser-client';
import { routeTree } from '../routeTree.gen';
import { sendTestRequest } from './send-test-request';

export interface RenderedRoute extends RenderResult<typeof queries, Document, HTMLElement> {
  readonly queryClient: QueryClient;
}

// The root route renders the whole document, so the route renders into the document itself.
export function renderRoute(path: string): RenderedRoute {
  const client = buildBrowserClient(sendTestRequest);

  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });

  const router = createRouter({
    context: { client, clock: systemClock, queryClient, queryUtils: buildQueryUtils(client) },
    history: createMemoryHistory({ initialEntries: [path] }),
    routeTree,
  });

  const rendered = render(
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
    { baseElement: document.body, container: document },
  );

  return { ...rendered, queryClient };
}
