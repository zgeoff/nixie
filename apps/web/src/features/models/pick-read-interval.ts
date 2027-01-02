import type { ModelsRead } from './types.ts';

const SHORTEST_READ_MS = 10_000;

export interface LastRead {
  readonly data: ModelsRead | undefined;

  // When the models last came, and when a read last failed. 0 for never.
  readonly dataUpdatedAt: number;
  readonly errorUpdatedAt: number;
}

// How long after the last read the page reads the models again: soon while someone signs in, and
// just after the copies of requests end by themselves. A read that failed counts as the last one too,
// so the next comes soon.
export function pickReadInterval(last: LastRead): number | false {
  if (last.data === undefined) {
    return false;
  }

  if (last.data.connections.some((connection) => connection.signIn?.state === 'waiting')) {
    return SHORTEST_READ_MS;
  }

  const untilMs = last.data.copies?.untilMs ?? null;
  const readAtMs = Math.max(last.dataUpdatedAt, last.errorUpdatedAt);

  return untilMs === null ? false : Math.max(SHORTEST_READ_MS, untilMs - readAtMs + 1000);
}
