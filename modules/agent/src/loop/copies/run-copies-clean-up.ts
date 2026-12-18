import { LOOP_REQUEST_TYPE } from '../constants.ts';
import type { WorkContext } from '../turn/types.ts';
import { collectOldCopies } from './collect-old-copies.ts';
import type { CopyLimits } from './types.ts';

// Forgets each copy past the limits, and its file goes with it.
export async function runCopiesCleanUp(context: WorkContext, limits: CopyLimits): Promise<void> {
  const copies = await context.read((tx) =>
    tx.db
      .selectFrom('agent_copies')
      .select(['copy_id as copyID', 'at_ms as atMs', 'bytes'])
      .execute(),
  );

  for (const copyID of collectOldCopies(copies, limits, context.atMs)) {
    await context.write((tx) => tx.forget({ type: LOOP_REQUEST_TYPE, id: copyID }));
  }
}
