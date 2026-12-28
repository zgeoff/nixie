import { parseStored } from '@heynixie/kernel';
import type { EventEnvelope, Projection } from '@heynixie/kernel';
import { z } from 'zod';
import { TOOL_USED } from '../constants.ts';
import type { CallsTables } from '../types.ts';

const toolUsed = z.object({
  toolUseID: z.string(),
  kind: z.string(),
});

// One row for each tool that a call used, for the last time it was asked for. It holds no words, so a
// forget leaves it.
export const TOOL_USES_PROJECTION: Projection<CallsTables> = {
  name: 'tool-uses',
  version: 2,
  kinds: [TOOL_USED],
  reset: async (db) => {
    await db.deleteFrom('calls_tool_uses').execute();
  },
  apply: writeEvent,
  forget: (db, event, isReplaying) =>
    isReplaying === true ? writeEvent(db, event) : Promise.resolve(),
};

async function writeEvent(
  db: Parameters<Projection<CallsTables>['apply']>[0],
  event: EventEnvelope,
): Promise<void> {
  const clear = parseStored(TOOL_USED, toolUsed, event.clear);

  const kept = {
    event_id: event.eventID,
    seq: event.seq,
    kind: clear.kind,
  };

  await db
    .insertInto('calls_tool_uses')
    .values({ call_id: event.subject.id, tool_use_id: clear.toolUseID, ...kept })
    .onConflict((conflict) => conflict.columns(['call_id', 'tool_use_id']).doUpdateSet(kept))
    .execute();
}
