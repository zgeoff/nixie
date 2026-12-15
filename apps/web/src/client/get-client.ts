import type { LinkFetch } from '@heynixie/contract';
import { sessionCookieName } from '@heynixie/contract';
import { createIsomorphicFn } from '@tanstack/react-start';
import { getCookie } from '@tanstack/react-start/server';
import { buildBrowserClient } from './build-browser-client';
import { buildServerClient } from './build-server-client';
import { requireAPIURL } from './require-api-url';

// The Start compiler keeps one branch per bundle, so the browser bundle holds no server client,
// cookie handling or private URL.
export const getClient = createIsomorphicFn()
  .server((send: LinkFetch, readEnv: (name: string) => string | undefined) =>
    buildServerClient(requireAPIURL(readEnv), send, () => getCookie(sessionCookieName)),
  )
  .client((send: LinkFetch) => buildBrowserClient(send));
