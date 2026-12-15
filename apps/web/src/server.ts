import { join } from 'node:path';
import handler, { createServerEntry } from '@tanstack/react-start/server-entry';
import { makeWebFetch } from './client/make-web-fetch';
import { requireAPIURL } from './client/require-api-url';
import { startWeb } from './start-web';

// Bun as PID 1 ignores SIGTERM unless the program handles it.
process.on('SIGTERM', () => {
  process.exit(0);
});

const web = startWeb();

export default createServerEntry({
  fetch: makeWebFetch({
    apiURL: requireAPIURL(web.readEnv),
    fetch: web.fetch,
    clientDir: join(import.meta.dir, '..', 'client'),
    startFetch: (request) => handler.fetch(request),
  }),
});
