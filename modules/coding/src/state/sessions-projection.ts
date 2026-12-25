import { parseStored } from '@heynixie/kernel';
import type { Projection } from '@heynixie/kernel';
import type { Transaction } from 'kysely';
import { match } from 'ts-pattern';
import { CODING_KINDS } from '../constants.ts';
import { CODING_CLEARS } from '../record/coding-clears.ts';
import type { CodingTables, SessionRow, SessionState } from '../types.ts';

const KINDS = [
  CODING_KINDS.found,
  CODING_KINDS.startBegan,
  CODING_KINDS.startTried,
  CODING_KINDS.startFailed,
  CODING_KINDS.bound,
  CODING_KINDS.caughtUp,
  CODING_KINDS.happened,
  CODING_KINDS.watchSet,
  CODING_KINDS.stopWanted,
  CODING_KINDS.ended,
  CODING_KINDS.letGo,
  CODING_KINDS.lost,
  CODING_KINDS.closed,

  // Changes no row. The log takes only what a projection lists.
  CODING_KINDS.wordsKept,
] as const;

export const sessionsProjection: Projection<CodingTables> = {
  name: 'sessions',
  version: 1,
  kinds: KINDS,
  reset: async (db) => {
    await db.deleteFrom('coding_sessions').execute();
  },
  apply: (db, event) => applySessionEvent(db, event),
  forget: async (db, event) => {
    await db.deleteFrom('coding_sessions').where('session_id', '=', event.subject.id).execute();
  },
};

const NEW_ROW = {
  external_id: null,
  is_followed: 0,
  is_closed: 0,
  is_stop_wanted: 0,
  thread_id: null,
  watched: '[]',
  start_event_id: null,
  action_id: null,
  target: null,
  cursor: null,
  question_event_id: null,
  last_event_at_ms: null,
} as const;

type CodingDb = Transaction<CodingTables>;

type ProjectedEvent = Parameters<Projection<CodingTables>['apply']>[1];

async function applySessionEvent(db: CodingDb, event: ProjectedEvent): Promise<void> {
  const sessionID = event.subject.id;

  const update = async (row: Partial<SessionRow>): Promise<void> => {
    await db.updateTable('coding_sessions').set(row).where('session_id', '=', sessionID).execute();
  };

  await match(event.kind)
    .with(CODING_KINDS.found, async (kind) => {
      const clear = parseStored(kind, CODING_CLEARS[kind], event.clear);

      const known = await db
        .selectFrom('coding_sessions')
        .select(['how', 'words_event_id'])
        .where('session_id', '=', sessionID)
        .executeTakeFirst();

      // One that you started or joined before keeps the name it had then.
      const wordsID =
        known === undefined || known.how === 'found' ? event.eventID : known.words_event_id;

      await db
        .insertInto('coding_sessions')
        .values({
          ...NEW_ROW,
          session_id: sessionID,
          external_id: clear.externalID,
          how: 'found',
          state: clear.state,
          target: clear.target,
          words_event_id: event.eventID,
          since_ms: event.atMs,
        })
        .onConflict((conflict) =>
          conflict.column('session_id').doUpdateSet({
            state: clear.state,
            target: clear.target,
            words_event_id: wordsID,
          }),
        )
        .execute();
    })
    .with(CODING_KINDS.startBegan, async (kind) => {
      const clear = parseStored(kind, CODING_CLEARS[kind], event.clear);

      await db
        .insertInto('coding_sessions')
        .values({
          ...NEW_ROW,
          session_id: sessionID,
          how: 'started',
          state: 'starting',
          thread_id: clear.threadID,
          watched: JSON.stringify(clear.watched),
          words_event_id: event.eventID,
          start_event_id: event.eventID,
          action_id: clear.actionID,
          target: clear.target,
          since_ms: event.atMs,
        })
        .execute();
    })
    .with(CODING_KINDS.startTried, (kind) =>
      update({ cursor: parseStored(kind, CODING_CLEARS[kind], event.clear).cursor }),
    )
    .with(CODING_KINDS.startFailed, () =>
      update({ state: 'failed', cursor: null, is_stop_wanted: 0 }),
    )
    .with(CODING_KINDS.bound, (kind) => {
      const clear = parseStored(kind, CODING_CLEARS[kind], event.clear);

      return update({
        external_id: clear.externalID,
        how: clear.how,
        state: clear.state,
        is_followed: 1,
        is_closed: 0,
        thread_id: clear.threadID,
        watched: JSON.stringify(clear.watched),
        words_event_id: event.eventID,
        target: clear.target,
        cursor: clear.cursor,
        question_event_id: null,
      });
    })
    .with(CODING_KINDS.caughtUp, () => update({ cursor: null }))
    .with(CODING_KINDS.happened, async (kind) => {
      const clear = parseStored(kind, CODING_CLEARS[kind], event.clear);
      const state = pickState(clear.what);

      const row = await db
        .selectFrom('coding_sessions')
        .select('last_event_at_ms')
        .where('session_id', '=', sessionID)
        .executeTakeFirst();

      await update({
        last_event_at_ms: Math.max(clear.atMs, row?.last_event_at_ms ?? 0),
        ...(state === null
          ? {}
          : { state, question_event_id: clear.hasQuestion ? event.eventID : null }),
      });
    })
    .with(CODING_KINDS.watchSet, (kind) =>
      update({
        watched: JSON.stringify(parseStored(kind, CODING_CLEARS[kind], event.clear).watched),
      }),
    )
    .with(CODING_KINDS.stopWanted, () => update({ is_stop_wanted: 1 }))
    .with(CODING_KINDS.ended, () =>
      update({
        state: 'ended',
        is_followed: 0,
        is_stop_wanted: 0,
        cursor: null,
        question_event_id: null,
      }),
    )
    .with(CODING_KINDS.letGo, () =>
      update({ is_followed: 0, is_stop_wanted: 0, cursor: null, question_event_id: null }),
    )
    .with(CODING_KINDS.lost, () =>
      update({ state: 'lost', cursor: null, is_stop_wanted: 0, last_event_at_ms: event.atMs }),
    )
    .with(CODING_KINDS.closed, () => update({ is_closed: 1 }))
    .otherwise(() => Promise.resolve());
}

const STATES: readonly SessionState[] = ['running', 'waiting', 'idle', 'ended', 'gone'];

function pickState(what: string): SessionState | null {
  return STATES.find((state) => state === what) ?? null;
}
