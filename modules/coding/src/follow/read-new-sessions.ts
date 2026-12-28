import type { WorkerContext } from '@heynixie/kernel';
import { CODING_KINDS } from '../constants.ts';
import { writeCodingEvent } from '../record/write-coding-event.ts';
import { readFollowed } from '../state/read-followed.ts';
import { readService } from '../state/read-service.ts';
import type { CodingParts, CodingScope, SessionRow, TrailEvent } from '../types.ts';
import { pickHeldCursor } from './pick-held-cursor.ts';
import { readTrailPage } from './read-trail-page.ts';
import type { TrailPlace } from './types.ts';
import { writeTrailEvents } from './write-trail-events.ts';
import { writeTrailPlace } from './write-trail-place.ts';

type Context = WorkerContext<CodingScope>;

// Reads each newly followed session's own events from the place that its start took. The shared read
// starts behind that place only when it follows nothing else yet. The place held in memory is saved
// first, so a later start never reads events from before the session was followed as its news.
export async function readNewSessions(
  context: Context,
  parts: CodingParts,
  followed: readonly SessionRow[],
  place: TrailPlace | null,
): Promise<void> {
  const fresh = followed.filter((session) => session.cursor !== null);
  const last = fresh.at(-1);

  if (last === undefined) {
    return;
  }

  await context.write(async (tx) => {
    const service = await readService(tx);

    if (service === null) {
      return;
    }

    const cursor =
      service.cursor === null || fresh.length === followed.length
        ? last.cursor
        : pickHeldCursor(service, place);

    if (cursor !== null && cursor !== service.cursor) {
      await writeTrailPlace(tx, service.serviceID, cursor);
    }
  });

  for (const session of fresh) {
    await readNewSession(context, parts, session);
  }
}

async function readNewSession(
  context: Context,
  parts: CodingParts,
  session: SessionRow,
): Promise<void> {
  const events: TrailEvent[] = [];
  let cursor = session.cursor;

  while (cursor !== null && !context.closing.aborted) {
    const page = await readTrailPage(context, parts, { cursor, waitMs: 0 });

    events.push(...page.events.filter((event) => event.sessionID === session.external_id));

    cursor = page.events.length === 0 ? null : page.cursor;
  }

  if (cursor !== null) {
    return;
  }

  await context.write(async (tx) => {
    const followed = await readFollowed(tx);

    const current = followed.find((row) => row.session_id === session.session_id);

    if (current !== undefined) {
      await writeTrailEvents(tx, current, events);

      await writeCodingEvent(tx, {
        kind: CODING_KINDS.caughtUp,
        sessionID: current.session_id,
        clear: {},
      });
    }
  });
}
