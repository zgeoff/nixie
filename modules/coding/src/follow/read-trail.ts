import type { WorkerContext } from '@heynixie/kernel';
import { readService } from '../state/read-service.ts';
import type { CodingParts, CodingScope, TrailPage } from '../types.ts';
import { pickHeldCursor } from './pick-held-cursor.ts';
import { readTrailPage } from './read-trail-page.ts';
import type { TrailPlace } from './types.ts';

export interface TrailRead {
  readonly page: TrailPage;

  // The place the read went on from, or null when it went on from the store's.
  readonly place: TrailPlace | null;
}

// Reads the next page of the shared trail, from the place in memory when that still holds.
export async function readTrail(
  context: WorkerContext<CodingScope>,
  parts: CodingParts,
  held: TrailPlace | null,
  waitMs: number,
): Promise<TrailRead> {
  const service = await context.read(readService);

  // The service was disconnected while the round ran.
  if (service === null || service.cursor === null) {
    return { page: { cursor: '', events: [] }, place: null };
  }

  const heldCursor = pickHeldCursor(service, held);
  const cursor = heldCursor ?? service.cursor;

  const page = await readTrailPage(context, parts, { cursor, waitMs });

  return { page, place: heldCursor === null ? null : held };
}
