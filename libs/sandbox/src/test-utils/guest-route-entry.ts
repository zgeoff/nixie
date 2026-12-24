import { fileURLToPath } from 'node:url';

// The preload of each process sandbox, for a bundled build, which puts it beside itself.
export const guestRouteEntry = fileURLToPath(new URL('route-guest-fetch.ts', import.meta.url));
