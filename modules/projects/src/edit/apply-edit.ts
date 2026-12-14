import { writeRecordsInTransaction } from '@heynixie/log/records';
import type { WriteTransaction } from '@heynixie/log/records';
import invariant from 'tiny-invariant';
import { ProjectError } from '../project-error';
import { readHead } from '../read/read-head';
import { readReplay } from '../read/read-replay';
import type { ProjectContext, ProjectTables, Snapshot, Staged } from '../types';

export async function applyEdit(
  context: ProjectContext,
  scope: string,
  tx: WriteTransaction,
  stage: Staged,
): Promise<Snapshot> {
  if (stage.scope !== scope) {
    throw new ProjectError({ error: 'missing' });
  }

  const snapshot = stage.snapshot;
  const write = stage.write;

  const replay = await readReplay(context, scope, stage, tx);

  if (replay) {
    if ('error' in replay) {
      throw new ProjectError(replay);
    }

    return replay;
  }

  if (!write) {
    throw new ProjectError({ error: 'missing' });
  }

  const db = tx.$extendTables<ProjectTables>();

  const revision = await db
    .selectFrom('project_revisions')
    .select('revision')
    .where('revision', '=', snapshot.revision)
    .executeTakeFirst();

  if (revision) {
    throw new ProjectError({ error: 'conflict' });
  }

  const pending = await db
    .deleteFrom('project_pending')
    .where('stage_id', '=', write.stageID)
    .returning('stage_id')
    .executeTakeFirst();

  if (!pending) {
    throw new ProjectError({ error: 'unavailable' });
  }

  if (write.expected) {
    const current = await readHead(context, scope, snapshot.project, tx);

    if ('error' in current) {
      throw new ProjectError(current);
    }

    if (current.revision !== write.expected.revision) {
      throw new ProjectError({ error: 'stale', current });
    }
  }

  const added = write.versions.reduce((sum, item) => sum + item.size, 0);

  const sizes = db
    .selectFrom('project_versions')
    .select((eb) => eb.fn.coalesce(eb.fn.sum<number>('size'), eb.val(0)).as('used'));

  const project = await sizes.where('project_id', '=', snapshot.project).executeTakeFirstOrThrow();
  const total = await sizes.executeTakeFirstOrThrow();

  if (project.used + added > context.limits.projectBytes) {
    throw new ProjectError({ error: 'too_large', limit: 'project' });
  }

  if (total.used + added > context.limits.totalBytes) {
    throw new ProjectError({ error: 'too_large', limit: 'total' });
  }

  if (write.expected) {
    await db
      .updateTable('projects')
      .set({ head: snapshot.revision })
      .where('project_id', '=', snapshot.project)
      .execute();
  } else {
    const created = await db
      .insertInto('projects')
      .values({
        project_id: snapshot.project,
        scope,
        key_id: write.keyID,
        head: snapshot.revision,
        state: 'active',
      })
      .onConflict((builder) => builder.column('project_id').doNothing())
      .returning('project_id')
      .executeTakeFirst();

    if (!created) {
      throw new ProjectError({ error: 'conflict' });
    }
  }

  const [record] = await writeRecordsInTransaction(tx, context.log, [
    {
      kind: 'project.committed',
      payload: { project: snapshot.project, revision: snapshot.revision },
      definitions: context.definitions(),
    },
  ]);

  invariant(record);

  await db
    .insertInto('project_revisions')
    .values({
      project_id: snapshot.project,
      revision: snapshot.revision,
      manifest: write.manifest,
      operation: stage.operation,
      sequence: record.sequence,
    })
    .execute();

  for (const version of write.versions) {
    await db
      .insertInto('project_versions')
      .values({
        project_id: snapshot.project,
        blob_id: version.blob,
        size: version.size,
        digest: version.digest,
      })
      .execute();
  }

  return snapshot;
}
