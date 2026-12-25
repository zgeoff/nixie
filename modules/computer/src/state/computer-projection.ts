import type { EventEnvelope, Projection } from '@heynixie/kernel';
import type { Transaction } from 'kysely';
import { COMPUTER_KINDS, DESKTOP_SUBJECT_TYPE } from '../constants.ts';
import type { ComputerTables } from '../types.ts';
import { parseClear } from './parse-clear.ts';

type ComputerDb = Transaction<ComputerTables>;

type Write = (db: ComputerDb, event: EventEnvelope) => Promise<unknown>;

const WRITES = new Map<string, Write>([
  [COMPUTER_KINDS.viewed, writeView],
  [COMPUTER_KINDS.opened, writeOpening],
  [
    COMPUTER_KINDS.siteNoted,
    (db, event) =>
      db
        .insertInto('computer_sites_to_clear')
        .values({ clearing_id: event.subject.id, event_id: event.eventID })
        .execute(),
  ],
  [COMPUTER_KINDS.filesChanged, writeFilesChanged],
  [COMPUTER_KINDS.takenOver, writeTakenOver],
  [COMPUTER_KINDS.handedBack, writeHandedBack],
  [COMPUTER_KINDS.asked, writeAsk],
  [COMPUTER_KINDS.askEnded, writeAskEnded],
]);

// Reads only what events keep in the clear, so a rebuild gives the same rows.
export const computerProjection: Projection<ComputerTables> = {
  name: 'desktop',
  version: 1,
  kinds: Object.values(COMPUTER_KINDS),
  reset: async (db) => {
    await db.deleteFrom('computer_views').execute();
    await db.deleteFrom('computer_openings').execute();
    await db.deleteFrom('computer_sites_to_clear').execute();
    await db.deleteFrom('computer_control').execute();
  },
  apply: async (db, event) => {
    await WRITES.get(event.kind)?.(db, event);
  },
  forget: removeForgotten,
};

async function writeView(db: ComputerDb, event: EventEnvelope): Promise<void> {
  const clear = parseClear.viewed(event.clear);

  await db
    .insertInto('computer_views')
    .values({
      view_id: event.subject.id,
      event_id: event.eventID,
      seq: event.seq,
      kind: clear.kind,
      guest: clear.guest,
      tab: clear.tab,
      page: clear.page,
      text_id: clear.text,
      picture_id: clear.picture,
      viewed_at_ms: event.atMs,
    })
    .execute();

  await writeLastTab(db, clear.tab);
}

// The guest counts its tabs: t1, t2. A forgotten view still counts, so no tab gets its name again.
async function writeLastTab(db: ComputerDb, tab: string | null): Promise<void> {
  const number = Number(tab?.slice(1) ?? 0);

  await db
    .updateTable('computer_control')
    .set({ last_tab: number })
    .where('last_tab', '<', number)
    .execute();
}

async function writeOpening(db: ComputerDb, event: EventEnvelope): Promise<void> {
  await addControlRow(db, event);

  await db
    .insertInto('computer_openings')
    .values({
      action_id: parseClear.opened(event.clear).action,
      event_id: event.eventID,
      seq: event.seq,
      opened_at_ms: event.atMs,
    })
    .onConflict((conflict) => conflict.doNothing())
    .execute();
}

const NO_ASK = {
  ask_event_id: null,
  ask_thread: null,
  asked_at_ms: null,
  ask_lapses_at_ms: null,
};

// Whether the desktop had no row yet.
async function addControlRow(db: ComputerDb, event: EventEnvelope): Promise<boolean> {
  const added = await db
    .insertInto('computer_control')
    .values({
      desktop_id: event.subject.id,
      last_tab: 0,
      files_changed_seq: 0,
      held_by: null,
      held_since_ms: null,
      held_thread: null,
      held_seq: 0,
      handed_back_event_id: null,
      ...NO_ASK,
      ask_seq: 0,
    })
    .onConflict((conflict) => conflict.doNothing())
    .executeTakeFirst();

  return (added.numInsertedOrUpdatedRows ?? 0n) > 0n;
}

async function writeFilesChanged(db: ComputerDb, event: EventEnvelope): Promise<void> {
  const isNew = await addControlRow(db, event);

  // A desktop that the event names for the first time holds no files yet.
  if (isNew) {
    return;
  }

  await db
    .updateTable('computer_control')
    .set({ files_changed_seq: event.seq })
    .where('desktop_id', '=', event.subject.id)
    .where('files_changed_seq', '<', event.seq)
    .execute();
}

// A person who holds the desktop can change any file.
async function writeTakenOver(db: ComputerDb, event: EventEnvelope): Promise<void> {
  await writeFilesChanged(db, event);

  const taken = parseClear.takenOver(event.clear);

  await db
    .updateTable('computer_control')
    .set({
      held_by: taken.connection,
      held_since_ms: event.atMs,
      held_thread: taken.thread,
      held_seq: event.seq,
    })
    .where('desktop_id', '=', event.subject.id)
    .where('held_seq', '<=', event.seq)
    .execute();
}

async function writeHandedBack(db: ComputerDb, event: EventEnvelope): Promise<void> {
  await writeFilesChanged(db, event);
  await writeLastTab(db, parseClear.handedBack(event.clear).lastTab);

  await db
    .updateTable('computer_control')
    .set({
      held_by: null,
      held_since_ms: null,
      held_thread: null,
      held_seq: event.seq,
      handed_back_event_id: event.eventID,
    })
    .where('desktop_id', '=', event.subject.id)
    .where('held_seq', '<=', event.seq)
    .execute();
}

async function writeAsk(db: ComputerDb, event: EventEnvelope): Promise<void> {
  const clear = parseClear.asked(event.clear);

  await addControlRow(db, event);

  await db
    .updateTable('computer_control')
    .set({
      ask_event_id: event.eventID,
      ask_thread: clear.thread,
      asked_at_ms: event.atMs,
      ask_lapses_at_ms: clear.lapsesAtMs,
      ask_seq: event.seq,
    })
    .where('desktop_id', '=', event.subject.id)
    .where('ask_seq', '<=', event.seq)
    .execute();
}

async function writeAskEnded(db: ComputerDb, event: EventEnvelope): Promise<void> {
  await db
    .updateTable('computer_control')
    .set({ ...NO_ASK, ask_seq: event.seq })
    .where('desktop_id', '=', event.subject.id)
    .where('ask_seq', '<=', event.seq)
    .execute();
}

// A forgotten event of the desktop still counts for what it changed, less the words it held. A
// rebuild meets it here for the first time, and the live store for the second, so each write keeps to
// the order of the log.
async function removeForgotten(db: ComputerDb, event: EventEnvelope): Promise<void> {
  if (event.subject.type === DESKTOP_SUBJECT_TYPE) {
    await WRITES.get(event.kind)?.(db, event);

    await removeDesktopWords(db, event);

    return;
  }

  if (event.kind === COMPUTER_KINDS.viewed) {
    await writeLastTab(db, parseClear.viewed(event.clear).tab);
  }

  await db.deleteFrom('computer_views').where('view_id', '=', event.subject.id).execute();

  await db
    .deleteFrom('computer_sites_to_clear')
    .where('clearing_id', '=', event.subject.id)
    .execute();
}

async function removeDesktopWords(db: ComputerDb, event: EventEnvelope): Promise<void> {
  await db.deleteFrom('computer_openings').where('event_id', '=', event.eventID).execute();

  await db
    .updateTable('computer_control')
    .set(NO_ASK)
    .where('ask_event_id', '=', event.eventID)
    .execute();

  await db
    .updateTable('computer_control')
    .set({ handed_back_event_id: null })
    .where('handed_back_event_id', '=', event.eventID)
    .execute();
}
