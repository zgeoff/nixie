import type { WriteTransaction } from '@heynixie/log/records';
import type { Failure, ProjectContext, ProjectTables, Snapshot, Staged } from '../types';
import { readManifest } from './read-manifest';

export async function readReplay(
  context: ProjectContext,
  scope: string,
  request: Pick<Staged, 'operation' | 'fingerprint'>,
  tx?: WriteTransaction,
): Promise<Snapshot | Failure | null> {
  const db = (tx ?? context.log.writer.db).$extendTables<ProjectTables>();

  const saved = await db
    .selectFrom('project_revisions')
    .select(['project_id', 'revision'])
    .where('operation', '=', request.operation)
    .executeTakeFirst();

  if (!saved) {
    return null;
  }

  const snapshot = { project: saved.project_id, revision: saved.revision };

  const state = await readManifest(context, scope, snapshot, tx);

  if ('error' in state) {
    return state;
  }

  return state.manifest.fingerprint === request.fingerprint ? snapshot : { error: 'conflict' };
}
