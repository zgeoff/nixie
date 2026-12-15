import { removeKeyIDs, withWriteTransaction } from '@heynixie/log/records';
import { z } from 'zod';
import type { ProjectContext, ProjectTables } from '../types';

export async function removeStage(context: ProjectContext, stageID: string): Promise<void> {
  const abandoned = crypto.randomUUID();

  const pending = await withWriteTransaction(context.log.writer, (tx) =>
    tx
      .$extendTables<ProjectTables>()
      .updateTable('project_pending')
      .set({ stage_id: abandoned })
      .where('stage_id', '=', stageID)
      .returningAll()
      .executeTakeFirst(),
  );

  if (!pending) {
    return;
  }

  if (pending.key_id !== null) {
    await removeKeyIDs(context.log, [pending.key_id]);
  }

  for (const id of z.array(z.string()).parse(JSON.parse(pending.blob_ids))) {
    await context.blobs.remove(id);
  }

  await withWriteTransaction(context.log.writer, async (tx) => {
    await tx
      .$extendTables<ProjectTables>()
      .deleteFrom('project_pending')
      .where('stage_id', '=', abandoned)
      .execute();
  });
}
