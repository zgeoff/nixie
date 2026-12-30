import { MINUTE_MS } from '../constants.ts';

// How long nixie waits to ask again when neither the site nor the page names a time.
export const RETRY_MS = 5 * MINUTE_MS;
