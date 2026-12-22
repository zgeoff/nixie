import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { buildBrowserClient } from '../client/build-browser-client.ts';
import { NixieClientContext } from '../utils/nixie-client-context.ts';
import { buildStubTimer } from './build-stub-timer.ts';

// The markup of a component's first render inside the signed-in app, before any effect or call.
export function renderSignedInMarkup(children: ReactNode): string {
  const nixie = {
    client: buildBrowserClient(fetch),
    now: () => 0,
    startTimer: buildStubTimer().startTimer,
  };

  return renderToStaticMarkup(
    <QueryClientProvider client={new QueryClient()}>
      <NixieClientContext value={nixie}>{children}</NixieClientContext>
    </QueryClientProvider>,
  );
}
