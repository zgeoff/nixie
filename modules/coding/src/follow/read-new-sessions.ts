import type { WorkerContext } from '@heynixie/kernel';
import { CODING_KINDS, SERVICE_SUBJECT_TYPE } from '../constants.ts';
import { writeCodingEvent } from '../record/write-coding-event.ts';
import { readFollowed } from '../state/read-followed.ts';
import { readService } from '../state/read-service.ts';
import type { CodingParts, CodingScope, SessionRow, TrailEvent } from '../types.ts';
import { readTrailPage } from './read-trail-page.ts';
import { writeTrailEvents } from './write-trail-events.ts';

type Context = WorkerContext<CodingScope>;

// Reads each newly followed session's own events from the place that its start took. The shared read
// starts behind that place only when it follows nothing else yet.
export async function readNewSessions(
  context: Context,
  parts: CodingParts,
  followed: readonly SessionRow[],
): Promise<void> {
  const fresh = followed.filter((session) => session.cursor !== null);
  const last = fresh.at(-1);

  if (last === undefined) {
    return;
  }

  await context.write(async (tx) => {
    const service = await readService(tx);

    if (service !== null && (service.cursor === null || fresh.length === followed.length)) {
      await tx.append({
        kind: CODING_KINDS.trailRead,
        subject: { type: SERVICE_SUBJECT_TYPE, id: service.serviceID },
        clear: { cursor: last.cursor },
      });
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
