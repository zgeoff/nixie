import type { PendingVersion, ProjectContext, ProjectTables, Tree } from '../types';

export async function readRetainedTree(
  context: ProjectContext,
  project: string,
  tree: Tree,
): Promise<Tree> {
  const db = context.log.writer.db.$extendTables<ProjectTables>();

  const existing = new Map<string, string>();

  const pending: PendingVersion[] = [];

  for (const item of tree.pending) {
    const held = await db
      .selectFrom('project_versions')
      .select('blob_id')
      .where('project_id', '=', project)
      .where('digest', '=', item.digest)
      .executeTakeFirst();

    if (held) {
      existing.set(item.blob, held.blob_id);
    } else {
      pending.push(item);
    }
  }

  const files = tree.files.map((file) => ({ ...file, blob: existing.get(file.blob) ?? file.blob }));

  return { files, pending };
}
