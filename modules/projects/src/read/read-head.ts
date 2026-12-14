import type { WriteTransaction } from '@heynixie/log/records';
import type { Failure, ProjectContext, ProjectTables, Snapshot } from '../types';

export async function readHead(
  context: ProjectContext,
  scope: string,
  project: string,
  tx?: WriteTransaction,
): Promise<Snapshot | Failure> {
  const row = await (tx ?? context.log.writer.db)
    .$extendTables<ProjectTables>()
    .selectFrom('projects')
    .select('head')
    .where('project_id', '=', project)
    .where('scope', '=', scope)
    .where('state', '=', 'active')
    .executeTakeFirst();

  return row ? { project, revision: row.head } : { error: 'missing' };
}
