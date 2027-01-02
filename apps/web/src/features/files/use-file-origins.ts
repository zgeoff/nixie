import { useQueries } from '@tanstack/react-query';
import type { ReadProblemProps } from '../../system/act/read-problem.tsx';
import { useReadAct } from '../../system/act/use-read-act.ts';
import type { ListedFile, Origin } from '../../system/modules/types.ts';
import { useWebModules } from '../../system/modules/use-web-modules.ts';
import { buildSubjectNameKey } from '../../system/subjects/build-subject-name-key.ts';

export interface FileOrigin extends Origin {
  readonly area?: string | undefined;
}

export interface FileOriginsRead {
  readonly origins: readonly FileOrigin[];

  // of the modules that failed to answer, for a retry
  readonly read: ReadProblemProps['read'];
}

// What each module can say of the file. A module that fails to answer keeps what it said before.
export function useFileOrigins(file: ListedFile): FileOriginsRead {
  const modules = useWebModules();
  const read = useReadAct();
  const sources = modules.filter((module) => module.describeFile !== undefined);

  return useQueries({
    queries: sources.map((module) => ({
      queryKey: [
        ...buildSubjectNameKey(module.subjects?.types[0] ?? module.name),
        'file',
        module.name,
        file.file,
      ],
      queryFn: () => module.describeFile?.(file, read) ?? Promise.resolve(null),
      meta: { hidesOldOnFailure: true },
    })),
    combine: (answers) => {
      const failed = answers.filter((answer) => answer.isError);

      return {
        origins: answers.flatMap((answer, index) =>
          answer.data === null || answer.data === undefined
            ? []
            : [{ ...answer.data, area: sources[index]?.area }],
        ),
        read: {
          isError: failed.length > 0,
          isFetching: failed.some((answer) => answer.isFetching),
          error: failed[0]?.error,
          refetch: () => {
            for (const answer of failed) {
              void answer.refetch();
            }
          },
        },
      };
    },
  });
}
