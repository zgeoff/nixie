import { z } from 'zod';
import { WATCHED_EVENTS } from '../constants.ts';
import type { SessionRow, WatchedEvent } from '../types.ts';

const watched = z.array(z.enum(WATCHED_EVENTS));

export function parseWatched(row: Pick<SessionRow, 'watched'>): readonly WatchedEvent[] {
  return watched.parse(JSON.parse(row.watched));
}
