import type { Projection } from '@heynixie/kernel';
import { STOPPED_KIND } from '../constants.ts';
import type { ChatTables } from '../types.ts';
import { parseStoppedClear } from './parse-stopped-clear.ts';

// Each send that the user stopped, which the rules refuse from then on. A stop holds no words, and
// nothing forgets one.
export const STOPPED_PROJECTION: Projection<ChatTables> = {
  name: 'stopped',
  version: 1,
  kinds: [STOPPED_KIND],
  reset: async (db) => {
    await db.deleteFrom('conversation_stopped').execute();
  },
  apply: async (db, event) => {
    const rows = parseStoppedClear(event.clear).sends.map((send) => ({
      send_id: send.sendID,
      action_id: send.actionID,
    }));

    if (rows.length > 0) {
      await db
        .insertInto('conversation_stopped')
        .values(rows)
        .onConflict((conflict) => conflict.column('send_id').doNothing())
        .execute();
    }
  },
  forget: () => Promise.resolve(),
};
