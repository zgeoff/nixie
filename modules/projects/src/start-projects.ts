import type { ErasureRegistry } from '@heynixie/log/erasure';
import type { WriteTransaction } from '@heynixie/log/records';
import { buildProjectStore } from './build-project-store';
import { removeStage } from './edit/remove-stage';
import { buildProjectErasable, projectErasableDescriptor } from './erasure/build-project-erasable';
import type { ProjectContext, ProjectTables } from './types';

export type Projects = Awaited<ReturnType<typeof startProjects>>;

export async function startProjects(
  context: ProjectContext & { readonly erasure: ErasureRegistry },
) {
  const pending = await context.log.writer.db
    .$extendTables<ProjectTables>()
    .selectFrom('project_pending')
    .select('stage_id')
    .execute();

  for (const row of pending) {
    await removeStage(context, row.stage_id);
  }

  const erasure = context.erasure.register({
    ...projectErasableDescriptor,
    ...buildProjectErasable(context),
  });

  return {
    forScope: (scope: string) => buildProjectStore(context, scope),
    forget: async (
      project: string,
      writeInTransaction?: (tx: WriteTransaction) => Promise<void>,
    ) => {
      const references: string[] = [];

      const begun = await erasure.begin(
        { project, references },
        { by: 'user', ...(writeInTransaction ? { writeInTransaction } : {}) },
      );

      if (begun.status === 'refused') {
        if (begun.reason === 'already_begun') {
          return { status: 'erasing' } as const;
        }

        return references.length > 0
          ? ({ error: 'referenced', references } as const)
          : ({ error: 'missing' } as const);
      }

      await erasure.finish(project);

      return { status: 'forgotten' } as const;
    },
  };
}
