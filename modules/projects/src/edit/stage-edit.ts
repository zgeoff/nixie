import { createHash } from 'node:crypto';
import { createShortID } from '@heynixie/db/database';
import { createRecordKey, encodeAttachment, withWriteTransaction } from '@heynixie/log/records';
import { readHead } from '../read/read-head';
import { readManifest } from '../read/read-manifest';
import { readReplay } from '../read/read-replay';
import type { Change, Edit, Failure, ProjectContext, ProjectTables, Staged } from '../types';
import { buildTree } from './build-tree';
import { readRetainedTree } from './read-retained-tree';
import { removeStage } from './remove-stage';

export async function stageEdit(
  context: ProjectContext,
  scope: string,
  request: Edit,
  operationID: string,
): Promise<Staged | Failure> {
  const edit = structuredClone(request);

  const operation = createHash('sha256')
    .update(JSON.stringify([scope, operationID]))
    .digest('hex');

  const fingerprint = buildFingerprint(edit);

  const replay = await readReplay(context, scope, { operation, fingerprint });

  if (replay !== null) {
    return 'error' in replay
      ? replay
      : { scope, operation, fingerprint, snapshot: replay, write: null };
  }

  const expected = 'expected' in edit ? edit.expected : null;
  const snapshot = { project: expected?.project ?? createShortID(), revision: createShortID() };

  if (expected) {
    const current = await readHead(context, scope, expected.project);

    if ('error' in current) {
      return current;
    }

    if (current.revision !== expected.revision) {
      return { error: 'stale', current };
    }
  }

  const source =
    'name' in edit
      ? {
          manifest: { name: edit.name, files: [], salt: crypto.randomUUID() },
          keyID: crypto.randomUUID(),
          key: null,
        }
      : await readManifest(context, scope, {
          project: snapshot.project,
          revision: 'restore' in edit ? edit.restore : edit.expected.revision,
        });

  if ('error' in source) {
    return source;
  }

  const changes = 'changes' in edit ? edit.changes : [];
  const edited = buildTree(source.manifest.files, changes, source.manifest.salt);

  if ('error' in edited) {
    return edited;
  }

  const tree = expected ? await readRetainedTree(context, snapshot.project, edited) : edited;
  const stageID = crypto.randomUUID();

  const versions = tree.pending.map((item) => ({
    blob: item.blob,
    digest: item.digest,
    size: item.bytes.byteLength,
  }));

  const newBytes = versions.reduce((sum, item) => sum + item.size, 0);

  if (newBytes > context.limits.projectBytes) {
    return { error: 'too_large', limit: 'project' };
  }

  if (newBytes > context.limits.totalBytes) {
    return { error: 'too_large', limit: 'total' };
  }

  await withWriteTransaction(context.log.writer, async (tx) => {
    await tx
      .$extendTables<ProjectTables>()
      .insertInto('project_pending')
      .values({
        stage_id: stageID,
        key_id: expected ? null : source.keyID,
        blob_ids: JSON.stringify(versions.map((item) => item.blob)),
      })
      .execute();
  });

  try {
    const record = source.key ? source : await createRecordKey(context.log, source.keyID);
    const key = record.key;

    if (!key) {
      throw new Error('missing key');
    }

    for (const version of tree.pending) {
      const sealed = await encodeAttachment(key, version.blob, {
        position: 1,
        bytes: version.bytes,
      });

      await context.blobs.put(version.blob, sealed);
    }

    const bytes = new TextEncoder().encode(
      JSON.stringify({
        name: source.manifest.name,
        salt: source.manifest.salt,
        files: tree.files,
        fingerprint,
      }),
    );

    const manifest = await encodeAttachment(key, snapshot.revision, { position: 0, bytes });

    return {
      scope,
      operation,
      fingerprint,
      snapshot,
      write: { stageID, keyID: source.keyID, expected, manifest, versions },
    };
  } catch {
    await removeStage(context, stageID);

    return { error: 'unavailable' };
  }
}

function buildFingerprint(edit: Edit): string {
  const input = 'name' in edit ? [edit.name] : [edit.expected.project, edit.expected.revision];
  const action = 'restore' in edit ? edit.restore : edit.changes.map(buildChangeIdentity);

  return createHash('sha256')
    .update(JSON.stringify([input, action]))
    .digest('hex');
}

function buildChangeIdentity(change: Change): string[] {
  if ('put' in change) {
    return [
      'put',
      change.put,
      change.mediaType,
      createHash('sha256').update(change.bytes).digest('hex'),
    ];
  }

  if ('move' in change) {
    return ['move', change.move, change.to];
  }

  return ['remove', change.remove];
}
