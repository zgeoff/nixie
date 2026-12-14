import { decodeAttachment, withWriteTransaction } from '@heynixie/log/records';
import type { WriteTransaction } from '@heynixie/log/records';
import { applyEdit } from './edit/apply-edit';
import { isValidPath } from './edit/is-valid-path';
import { removeStage } from './edit/remove-stage';
import { stageEdit } from './edit/stage-edit';
import { ProjectError } from './project-error';
import { readHead } from './read/read-head';
import { readManifest } from './read/read-manifest';
import type {
  Change,
  Edit,
  Entry,
  Failure,
  FileRef,
  ProjectContext,
  ProjectTables,
  Snapshot,
  Staged,
} from './types';

export type ProjectStore = ReturnType<typeof buildProjectStore>;

export function buildProjectStore(context: ProjectContext, scope: string) {
  const db = context.log.writer.db.$extendTables<ProjectTables>();

  const discard = async (staged: Staged) => {
    if (staged.scope === scope && staged.write) {
      await removeStage(context, staged.write.stageID);
    }
  };

  const commitEdit = async (edit: Edit, operationID: string): Promise<Snapshot | Failure> => {
    const staged = await stageEdit(context, scope, edit, operationID);

    if ('error' in staged) {
      return staged;
    }

    try {
      return await withWriteTransaction(context.log.writer, (tx) =>
        applyEdit(context, scope, tx, staged),
      );
    } catch (error) {
      if (error instanceof ProjectError) {
        return error.failure;
      }

      throw error;
    } finally {
      await discard(staged);
    }
  };

  return {
    create: (name: string, operationID: string) => commitEdit({ name, changes: [] }, operationID),
    commit: (expected: Snapshot, changes: readonly Change[], operationID: string) =>
      commitEdit({ expected, changes }, operationID),
    restore: (expected: Snapshot, restore: string, operationID: string) =>
      commitEdit({ expected, restore }, operationID),
    head: (project: string) => readHead(context, scope, project),
    history: async (project: string, offset: number, limit: number) => {
      const revisions = await db
        .selectFrom('projects as p')
        .innerJoin('project_revisions as r', 'r.project_id', 'p.project_id')
        .select('r.revision')
        .where('p.project_id', '=', project)
        .where('p.scope', '=', scope)
        .where('p.state', '=', 'active')
        .orderBy('r.sequence', 'desc')
        .offset(offset)
        .limit(limit)
        .execute();

      return revisions.map((row) => row.revision);
    },
    stage: (edit: Edit, operationID: string) => stageEdit(context, scope, edit, operationID),
    apply: (tx: WriteTransaction, staged: Staged) => applyEdit(context, scope, tx, staged),
    discard,
    list: async (snapshot: Snapshot, path: string): Promise<Entry[] | Failure> => {
      if (path !== '' && !isValidPath(path)) {
        return { error: 'invalid_path' };
      }

      const state = await readManifest(context, scope, snapshot);

      if ('error' in state) {
        return state;
      }

      return state.manifest.files
        .filter((entry) => path === '' || entry.path.startsWith(`${path}/`))
        .map((entry) => ({
          file: entry.file,
          path: entry.path,
          mediaType: entry.mediaType,
          size: entry.size,
        }));
    },
    read: async (snapshot: Snapshot, ref: FileRef): Promise<Uint8Array<ArrayBuffer> | Failure> => {
      const path = 'path' in ref ? ref.path : ref.file;

      if ('path' in ref && !isValidPath(path)) {
        return { error: 'invalid_path', path };
      }

      const state = await readManifest(context, scope, snapshot);

      if ('error' in state) {
        return { ...state, path };
      }

      const file = state.manifest.files.find((entry) =>
        'path' in ref ? entry.path === ref.path : entry.file === ref.file,
      );

      if (!file) {
        return { error: 'missing', path };
      }

      try {
        const sealed = await context.blobs.get(file.blob);

        if (!sealed) {
          return { error: 'unavailable', path: file.path };
        }

        const bytes = await decodeAttachment(state.key, file.blob, { position: 1, sealed });
        const current = await readHead(context, scope, snapshot.project);

        if ('error' in current) {
          return { error: 'missing', path };
        }

        return bytes;
      } catch {
        return { error: 'unavailable', path: file.path };
      }
    },
    pin: async (tx: WriteTransaction, snapshot: Snapshot, reference: string): Promise<void> => {
      const state = await readManifest(context, scope, snapshot, tx);

      if ('error' in state) {
        throw new ProjectError(state);
      }

      await tx
        .$extendTables<ProjectTables>()
        .insertInto('project_pins')
        .values({ project_id: snapshot.project, revision: snapshot.revision, reference })
        .onConflict((builder) =>
          builder.columns(['project_id', 'reference']).doUpdateSet({ revision: snapshot.revision }),
        )
        .execute();
    },
    unpin: async (tx: WriteTransaction, project: string, reference: string): Promise<void> => {
      const current = await readHead(context, scope, project, tx);

      if ('error' in current) {
        throw new ProjectError(current);
      }

      await tx
        .$extendTables<ProjectTables>()
        .deleteFrom('project_pins')
        .where('project_id', '=', project)
        .where('reference', '=', reference)
        .execute();
    },
    readPin: async (project: string, reference: string): Promise<Snapshot | null> => {
      const row = await db
        .selectFrom('project_pins as pin')
        .innerJoin('projects as p', 'pin.project_id', 'p.project_id')
        .select('pin.revision')
        .where('p.scope', '=', scope)
        .where('p.state', '=', 'active')
        .where('p.project_id', '=', project)
        .where('pin.reference', '=', reference)
        .executeTakeFirst();

      return row ? { project, revision: row.revision } : null;
    },
  };
}
