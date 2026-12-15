import { buildQueryUtils } from '@heynixie/contract';
import { QueryClient } from '@tanstack/react-query';
import { createRouter } from '@tanstack/react-router';
import { setupRouterSsrQueryIntegration } from '@tanstack/react-router-ssr-query';
import { getClient } from './client/get-client';
import { routeTree } from './routeTree.gen';
import { startWeb } from './start-web';

const web = startWeb();

export function getRouter() {
  const client = getClient(web.fetch, web.readEnv);

  const queryClient = new QueryClient();

  const router = createRouter({
    context: { client, clock: web.clock, queryClient, queryUtils: buildQueryUtils(client) },
    routeTree,
    scrollRestoration: true,
  });

  setupRouterSsrQueryIntegration({ queryClient, router });

  return router;
}
