import type { WorkerContext } from '@heynixie/kernel';
import type { CodingParts, CodingScope } from '../types.ts';
import { readTrailPage } from './read-trail-page.ts';
import { writePage } from './write-page.ts';

export interface SharedEvents {
  // The end of the trail, or null when nixie stopped before it was reached.
  readonly endCursor: string | null;

  // The service's IDs of the sessions that the events name.
  readonly named: ReadonlySet<string>;
}

// Saves what the trail says after this place, to its end, of the sessions that nixie follows already.
export async function readSharedEvents(
  context: WorkerContext<CodingScope>,
  parts: CodingParts,
  serviceID: string,
  from: string,
): Promise<SharedEvents> {
  const named = new Set<string>();

  let cursor = from;

  while (!context.closing.aborted) {
    const page = await readTrailPage(context, parts, { cursor, waitMs: 0 });

    if (page.events.length === 0) {
      return { endCursor: page.cursor, named };
    }

    await context.write((tx) =>
      writePage(tx, serviceID, { page, states: new Map(), isPlaceDue: false }),
    );

    for (const event of page.events) {
      named.add(event.sessionID);
    }

    cursor = page.cursor;
  }

  return { endCursor: null, named };
}
