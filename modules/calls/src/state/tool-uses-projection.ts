import { parseStored } from '@heynixie/kernel';
import type { Projection } from '@heynixie/kernel';
import { z } from 'zod';
import { TOOL_USED } from '../constants.ts';
import type { CallsTables } from '../types.ts';

const copied = z.object({ type: z.string(), id: z.string() });

const toolUsed = z.object({
  toolUseID: z.string(),
  kind: z.string(),
  copies: z.array(copied),
});

// One row for each tool that a call used, for the last time it was asked for. It holds no words, so a
// forget leaves it.
export const TOOL_USES_PROJECTION: Projection<CallsTables> = {
  name: 'tool-uses',
  version: 1,
  kinds: [TOOL_USED],
  reset: async (db) => {
    await db.deleteFrom('calls_tool_uses').execute();
  },
  apply: async (db, event) => {
    const clear = parseStored(TOOL_USED, toolUsed, event.clear);

    const kept = {
      event_id: event.eventID,
      seq: event.seq,
      kind: clear.kind,
      copies: JSON.stringify(clear.copies),
    };

    await db
      .insertInto('calls_tool_uses')
      .values({ call_id: event.subject.id, tool_use_id: clear.toolUseID, ...kept })
      .onConflict((conflict) => conflict.columns(['call_id', 'tool_use_id']).doUpdateSet(kept))
      .execute();
  },
  forget: () => Promise.resolve(),
};
