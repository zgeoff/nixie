import type { ConnectedServer } from '../types.ts';

const DAY_MS = 24 * 60 * 60_000;

// How many listings of one server nixie keeps in a day, because each can take 1 MiB of the user's disk.
export const MAX_KEPT_A_DAY = 10;

// When nixie may ask a server that changed its tools too often again, or null for one that it may ask.
export function pickAsksAgain(
  server: Pick<ConnectedServer, 'keptAtMs'>,
  nowMs: number,
): number | null {
  const oldest = server.keptAtMs.at(-MAX_KEPT_A_DAY);
  const againAtMs = oldest === undefined ? null : oldest + DAY_MS;

  return againAtMs === null || againAtMs <= nowMs ? null : againAtMs;
}
