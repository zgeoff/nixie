import { ErasureRefusedError } from '@heynixie/log/erasure';
import type { Erasable, ErasableDescriptor } from '@heynixie/log/erasure';
import type { ProjectContext, ProjectTables } from '../types';

export const projectErasableDescriptor = {
  kind: 'project',
  recordKinds: { erasable: [], forgettable: [], unforgettable: [] },
  legacyEnds: [],
} as const satisfies ErasableDescriptor;

export interface ProjectForget {
  readonly project: string;
  readonly references: string[];
}

export function buildProjectErasable(context: ProjectContext): Erasable<ProjectForget> {
  return {
    start: async (tx, request) => {
      const db = tx.$extendTables<ProjectTables>();

      const project = await db
        .selectFrom('projects')
        .select(['project_id', 'key_id', 'state'])
        .where('project_id', '=', request.project)
        .executeTakeFirst();

      if (!project) {
        throw new ErasureRefusedError('not_found');
      }

      if (project.state === 'erasing') {
        throw new ErasureRefusedError('already_begun');
      }

      const pins = await db
        .selectFrom('project_pins')
        .select('reference')
        .where('project_id', '=', request.project)
        .orderBy('reference')
        .execute();

      if (pins.length > 0) {
        request.references.push(...pins.map((pin) => pin.reference));
        throw new ErasureRefusedError('stale');
      }

      await db
        .updateTable('projects')
        .set({ state: 'erasing' })
        .where('project_id', '=', request.project)
        .execute();

      return {
        target: { kind: 'project', targetID: project.project_id, version: null },
        shortID: project.project_id,
        capture: {
          keys: { ids: [project.key_id] },
          cleanupKeys: [],
          sandboxCallIDs: [],
          purges: [],
          sessionCause: { sessions: 'none' },
          turnInputs: { threads: 'none', cleaned: false, floor: null },
        },
      };
    },
    hide: () => Promise.resolve(),
    readChildren: async (tx, target) => {
      const copies = await tx
        .$extendTables<ProjectTables>()
        .selectFrom('project_copies')
        .select('sequence')
        .where('project_id', '=', target.targetID)
        .execute();

      return copies.map((copy) => ({
        kind: 'record' as const,
        targetID: String(copy.sequence),
        version: null,
      }));
    },
    toRequest: (target) => ({ project: target.targetID, references: [] }),
    cleanIndexes: async (target) => {
      const versions = await context.log.writer.db
        .$extendTables<ProjectTables>()
        .selectFrom('project_versions')
        .select('blob_id')
        .where('project_id', '=', target.targetID)
        .execute();

      for (const version of versions) {
        await context.blobs.remove(version.blob_id);
      }
    },
    writeFinished: async (tx, finished) => {
      const target = finished.target;

      await tx
        .$extendTables<ProjectTables>()
        .deleteFrom('projects')
        .where('project_id', '=', target.targetID)
        .where('state', '=', 'erasing')
        .execute();
    },
  };
}
