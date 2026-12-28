import type { WriteTx } from '@heynixie/kernel';
import { readFollowed } from '../state/read-followed.ts';
import { readService } from '../state/read-service.ts';
import type { CodingScope, TrailPage } from '../types.ts';
import type { LiveState } from './types.ts';
import { writeState } from './write-state.ts';
import { writeTrailEvents } from './write-trail-events.ts';
import { writeTrailPlace } from './write-trail-place.ts';

interface ReadPage {
  readonly page: TrailPage;

  // How each session stood after the page was read, under nixie's ID for it.
  readonly states: ReadonlyMap<string, LiveState>;
  readonly isPlaceDue: boolean;
}

// Saves one page of the trail with the states read after it, and, when it is due, the place that nixie
// read up to.
export async function writePage(
  tx: WriteTx<CodingScope>,
  serviceID: string,
  read: ReadPage,
): Promise<void> {
  const service = await readService(tx);

  // You connected another service while the read was out.
  if (service?.serviceID !== serviceID) {
    return;
  }

  // A session that was let go while the read was out is left alone.
  const followed = await readFollowed(tx);

  // A session that nixie just began to follow reads its own events first, from the place that its start
  // took. The page can hold events from before that place.
  for (const session of followed.filter((row) => row.cursor === null)) {
    await writeTrailEvents(
      tx,
      session,
      read.page.events.filter((event) => event.sessionID === session.external_id),
    );

    const live = read.states.get(session.session_id);

    if (live !== undefined) {
      await writeState(tx, session, live);
    }
  }

  const cursor = read.page.cursor;

  if (read.isPlaceDue && cursor !== '' && service.cursor !== cursor) {
    await writeTrailPlace(tx, serviceID, cursor);
  }
}
