import type { WriteTx } from '@heynixie/kernel';
import { CODING_KINDS, SESSION_SUBJECT_TYPE } from '../constants.ts';
import { writeCodingEvent } from '../record/write-coding-event.ts';
import { readHappenedText } from '../state/read-happened-text.ts';
import { readSessionWords } from '../state/read-session-words.ts';
import { readSession } from '../state/read-session.ts';
import { toCodingID } from '../to-coding-id.ts';
import type { CodingParts, CodingScope, HistoryRow, SessionRow } from '../types.ts';
import { readHearer } from './read-hearer.ts';
import { readRounds } from './read-rounds.ts';

// The most that one commit tells. The next round tells the rest.
const TOLD_AT_ONCE = 50;

// Delivers what is saved and not told yet, and marks each as told in the same commit, so a crash tells
// nothing twice.
export async function writeTold(
  tx: WriteTx<CodingScope>,
  parts: CodingParts,
  canTell: (sessionID: string) => boolean,
): Promise<void> {
  const rows = await tx.db
    .selectFrom('coding_history')
    .selectAll()
    .where('telling', '=', 'due')
    .orderBy('seq')
    .execute();

  const waiting = rows.filter((row) => canTell(row.session_id));
  let told = 0;

  for (const row of waiting) {
    if (told === TOLD_AT_ONCE) {
      return;
    }

    const wasTold = await writeTelling(tx, parts, row);

    told += wasTold ? 1 : 0;
  }
}

async function writeTelling(
  tx: WriteTx<CodingScope>,
  parts: CodingParts,
  row: HistoryRow,
): Promise<boolean> {
  const session = await readSession(tx, row.session_id);

  if (session === null) {
    return false;
  }

  const subject = { type: SESSION_SUBJECT_TYPE, id: row.session_id } as const;

  const cause = await tx.readCauseState([subject]);

  // The thread hears it once you resume the session.
  if (cause.held?.scope === 'cause') {
    return false;
  }

  const hearer = await readHearer(tx, parts, session, row);

  if (hearer.kind === 'not-yet') {
    return false;
  }

  const clear = { eventID: row.event_id, messageRef: row.message_ref };

  if (hearer.kind === 'nobody') {
    await writeCodingEvent(tx, {
      kind: CODING_KINDS.told,
      sessionID: row.session_id,
      clear: { ...clear, threadID: null, rounds: null },
    });

    return true;
  }

  const rounds = row.wakes === 1 ? await readRounds(tx, parts, session, hearer.threadID) : null;

  const value = await readValue(tx, session, row);

  if (value !== null) {
    await parts.threads.deliver(tx.wired, hearer.threadID, 'happened', {
      key: row.event_id,
      value,

      wake: await readCanWake(tx, parts, rounds),
    });
  }

  await writeCodingEvent(tx, {
    kind: CODING_KINDS.told,
    sessionID: row.session_id,
    clear: { ...clear, threadID: hearer.threadID, rounds },
  });

  return true;
}

async function readValue(tx: WriteTx<CodingScope>, session: SessionRow, row: HistoryRow) {
  const words = await readSessionWords(tx, [session]);

  // The state of a session that runs again wakes nobody, so no message says it.
  if (row.kind === 'running') {
    return null;
  }

  const texts = row.kind === 'lost' ? null : await readHappenedText(tx, [row.event_id]);

  return {
    codingID: toCodingID(session.session_id),
    name: words.get(session.session_id)?.name ?? null,
    what: row.kind,
    text: texts?.get(row.event_id) ?? null,
  };
}

async function readCanWake(
  tx: WriteTx<CodingScope>,
  parts: CodingParts,
  rounds: { readonly count: number } | null,
): Promise<boolean> {
  if (rounds === null) {
    return false;
  }

  const limit = await parts.wakeLimit(tx.wired);

  return limit === 0 || rounds.count <= limit;
}
