import type { WriteTransaction } from '@heynixie/log/records';
import { decodeAttachment, readRecordKeys } from '@heynixie/log/records';
import type { Failure, Manifest, ProjectContext, ProjectTables, Snapshot } from '../types';
import { manifestSchema } from '../types';

interface ReadManifest {
  readonly key: CryptoKey;
  readonly keyID: string;
  readonly manifest: Manifest;
}

export async function readManifest(
  context: ProjectContext,
  scope: string,
  snapshot: Snapshot,
  tx?: WriteTransaction,
): Promise<
  | ReadManifest
  | Extract<Failure, { error: 'missing' | 'invalid_path' | 'conflict' | 'unavailable' }>
> {
  const db = (tx ?? context.log.writer.db).$extendTables<ProjectTables>();

  const row = await db
    .selectFrom('projects as p')
    .innerJoin('project_revisions as r', 'r.project_id', 'p.project_id')
    .select(['p.key_id', 'r.manifest'])
    .where('p.project_id', '=', snapshot.project)
    .where('p.scope', '=', scope)
    .where('p.state', '=', 'active')
    .where('r.revision', '=', snapshot.revision)
    .executeTakeFirst();

  if (!row) {
    return { error: 'missing' };
  }

  const keys = await readRecordKeys(context.log, [row.key_id]);

  const key = keys.get(row.key_id);

  if (!key) {
    return { error: 'unavailable' };
  }

  try {
    const bytes = await decodeAttachment(key, snapshot.revision, {
      position: 0,
      sealed: row.manifest,
    });

    const manifest = manifestSchema.parse(JSON.parse(new TextDecoder().decode(bytes)));

    return { key, keyID: row.key_id, manifest };
  } catch {
    return { error: 'unavailable' };
  }
}
