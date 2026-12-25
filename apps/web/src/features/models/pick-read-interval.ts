import type { ModelsRead } from './types.ts';

const SHORTEST_READ_MS = 10_000;

// How long after the last read the page reads the models again: soon while someone signs in, and
// just after the copies of requests end by themselves.
export function pickReadInterval(models: ModelsRead | undefined, readAtMs: number): number | false {
  if (models === undefined) {
    return false;
  }

  if (models.providers.some((provider) => provider.signIn?.state === 'waiting')) {
    return SHORTEST_READ_MS;
  }

  const untilMs = models.copies?.untilMs ?? null;

  return untilMs === null ? false : Math.max(SHORTEST_READ_MS, untilMs - readAtMs + 1000);
}
