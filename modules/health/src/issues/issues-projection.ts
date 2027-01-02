import { parseStored } from '@heynixie/kernel';
import type { Projection } from '@heynixie/kernel';
import { match } from 'ts-pattern';
import { z } from 'zod';
import { ISSUE_KINDS } from '../constants.ts';
import type { HealthTables } from '../types.ts';

// An issue's words are nixie's own, so they stay in the clear and a forget has nothing to erase.
const factsClear = z.object({
  text: z.string(),
  needsUser: z.boolean(),
  threadID: z.string().nullable(),
});

const openedClear = factsClear.extend({ part: z.string(), key: z.string() });

export const ISSUES_PROJECTION: Projection<HealthTables> = {
  name: 'issues',
  version: 1,
  kinds: Object.values(ISSUE_KINDS),
  reset: async (db) => {
    await db.deleteFrom('health_issues').execute();
  },
  apply: async (db, event) => {
    await match(event.kind)
      .with(ISSUE_KINDS.opened, (kind) => {
        const opened = parseStored(kind, openedClear, event.clear);

        return db
          .insertInto('health_issues')
          .values({
            issue_id: event.subject.id,
            part: opened.part,
            issue_key: opened.key,
            text: opened.text,
            needs_user: opened.needsUser ? 1 : 0,
            thread_id: opened.threadID,
            opened_at_ms: event.atMs,
            reworded_at_ms: null,
          })
          .execute();
      })
      .with(ISSUE_KINDS.changed, (kind) => {
        const changed = parseStored(kind, factsClear, event.clear);

        return db
          .updateTable('health_issues')
          .set((eb) => ({
            // Read from the row as it stood, so a change of anything else leaves it alone.
            reworded_at_ms: eb
              .case()
              .when('text', '!=', changed.text)
              .then(event.atMs)
              .else(eb.ref('reworded_at_ms'))
              .end(),
            text: changed.text,
            needs_user: changed.needsUser ? 1 : 0,
            thread_id: changed.threadID,
          }))
          .where('issue_id', '=', event.subject.id)
          .execute();
      })
      .with(ISSUE_KINDS.closed, () =>
        db.deleteFrom('health_issues').where('issue_id', '=', event.subject.id).execute(),
      )
      .otherwise(() => null);
  },
  forget: () => Promise.resolve(),
};
