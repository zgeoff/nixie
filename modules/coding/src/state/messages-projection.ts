import { parseStored } from '@heynixie/kernel';
import type { Projection } from '@heynixie/kernel';
import { match } from 'ts-pattern';
import { CODING_KINDS } from '../constants.ts';
import { CODING_CLEARS } from '../record/coding-clears.ts';
import type { CodingTables } from '../types.ts';

const KINDS = [
  CODING_KINDS.answerDue,
  CODING_KINDS.messageSent,
  CODING_KINDS.messageFailed,
] as const;

// Each message of your own to a session, in log order, with whether it reached the session.
export const messagesProjection: Projection<CodingTables> = {
  name: 'messages',
  version: 1,
  kinds: KINDS,
  reset: async (db) => {
    await db.deleteFrom('coding_messages').execute();
  },
  apply: async (db, event) => {
    await match(event.kind)
      .with(CODING_KINDS.answerDue, async (kind) => {
        const clear = parseStored(kind, CODING_CLEARS[kind], event.clear);

        if (clear.threadID !== null || clear.wordsID === undefined) {
          return;
        }

        await db
          .insertInto('coding_messages')
          .values({
            action_id: clear.actionID,
            session_id: event.subject.id,
            seq: event.seq,
            at_ms: event.atMs,
            words_event_id: clear.wordsID,
            state: 'waiting',
          })
          .execute();
      })
      .with(CODING_KINDS.messageSent, async (kind) => {
        const clear = parseStored(kind, CODING_CLEARS[kind], event.clear);

        await db
          .updateTable('coding_messages')
          .set({ state: 'sent' })
          .where('action_id', '=', clear.actionID)
          .execute();
      })
      .with(CODING_KINDS.messageFailed, async (kind) => {
        const clear = parseStored(kind, CODING_CLEARS[kind], event.clear);

        await db
          .updateTable('coding_messages')
          .set({ state: clear.state ?? 'unsure' })
          .where('action_id', '=', clear.actionID)
          .execute();
      })
      .otherwise(() => Promise.resolve());
  },
  forget: async (db, event) => {
    await db.deleteFrom('coding_messages').where('session_id', '=', event.subject.id).execute();
  },
};
