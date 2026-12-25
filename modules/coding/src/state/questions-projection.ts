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
  CODING_KINDS.told,
] as const;

// Each message whose answer nobody has heard yet, with who asked.
export const questionsProjection: Projection<CodingTables> = {
  name: 'questions',
  version: 1,
  kinds: KINDS,
  reset: async (db) => {
    await db.deleteFrom('coding_questions').execute();
  },
  apply: async (db, event) => {
    const sessionID = event.subject.id;

    await match(event.kind)
      .with(CODING_KINDS.answerDue, async (kind) => {
        const clear = parseStored(kind, CODING_CLEARS[kind], event.clear);

        await db
          .insertInto('coding_questions')
          .values({
            action_id: clear.actionID,
            session_id: sessionID,
            thread_id: clear.threadID,
            asked_seq: event.seq,
            message_ref: null,
          })
          .execute();
      })
      .with(CODING_KINDS.messageSent, async (kind) => {
        const clear = parseStored(kind, CODING_CLEARS[kind], event.clear);

        await db
          .updateTable('coding_questions')
          .set({ message_ref: clear.messageRef })
          .where('action_id', '=', clear.actionID)
          .execute();
      })
      .with(CODING_KINDS.messageFailed, async (kind) => {
        const clear = parseStored(kind, CODING_CLEARS[kind], event.clear);

        await db.deleteFrom('coding_questions').where('action_id', '=', clear.actionID).execute();
      })
      .with(CODING_KINDS.told, async (kind) => {
        const clear = parseStored(kind, CODING_CLEARS[kind], event.clear);

        if (clear.messageRef !== null) {
          await db
            .deleteFrom('coding_questions')
            .where('session_id', '=', sessionID)
            .where('message_ref', '=', clear.messageRef)
            .execute();
        }
      })
      .otherwise(() => Promise.resolve());
  },
  forget: async (db, event) => {
    await db.deleteFrom('coding_questions').where('session_id', '=', event.subject.id).execute();
  },
};
