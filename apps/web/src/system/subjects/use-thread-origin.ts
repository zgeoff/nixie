import { useQueries } from '@tanstack/react-query';
import { useReadAct } from '../act/use-read-act.ts';
import type { Origin, SourceThread } from '../modules/types.ts';
import { useWebModules } from '../modules/use-web-modules.ts';
import { buildSubjectNameKey } from './build-subject-name-key.ts';

export interface ThreadOriginRead {
  // whether a module that may own the thread has yet to answer
  readonly isPending: boolean;

  // null when no module says what page the thread has
  readonly origin: (Origin & { readonly to: string }) | null;
}

// What page shows a thread, from the module that owns it. A module that fails to answer counts as one
// that doesn't own it.
export function useThreadOrigin(asked: SourceThread | null): ThreadOriginRead {
  const read = useReadAct();
  const modules = useWebModules().filter((module) => module.describeThread !== undefined);

  return useQueries({
    queries:
      asked === null
        ? []
        : modules.map((module) => ({
            // under the name of the module's own subject, so a new name or a forget reads it again
            queryKey: [
              ...buildSubjectNameKey(module.subjects?.types[0] ?? module.name),
              'thread',
              asked.threadID,
              asked.atMs,
            ],
            queryFn: () => module.describeThread?.(asked, read) ?? Promise.resolve(null),
            staleTime: Number.POSITIVE_INFINITY,
          })),
    combine: (answers) => {
      const [origin = null] = answers.flatMap((answer) =>
        answer.data?.to === undefined ? [] : [{ ...answer.data, to: answer.data.to }],
      );

      return { origin, isPending: origin === null && answers.some((answer) => answer.isPending) };
    },
  });
}
