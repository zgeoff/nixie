import { useQueries } from '@tanstack/react-query';
import { useReadAct } from '../../system/act/use-read-act.ts';
import type { Origin, SourceThread } from '../../system/modules/types.ts';
import { useWebModules } from '../../system/modules/use-web-modules.ts';
import { buildSubjectNameKey } from '../../system/subjects/build-subject-name-key.ts';

export interface ThreadOriginRead {
  // whether a module that may own the thread has yet to answer
  readonly isPending: boolean;

  // null when no module says what page the thread has
  readonly origin: (Origin & { readonly to: string }) | null;
}

// What page shows a thread, from the module that owns it. A module that fails to answer counts as one
// that doesn't own it.
export function useThreadOrigin(asked: SourceThread): ThreadOriginRead {
  const read = useReadAct();
  const modules = useWebModules().filter((module) => module.describeThread !== undefined);

  return useQueries({
    queries: modules.map((module) => ({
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

      // A query that failed goes back to pending as another line asks it again. Counting that would
      // take the message off the page, then put it back to ask again, over and over.
      const isAsking = answers.some((answer) => answer.isPending && answer.errorUpdateCount === 0);

      return { origin, isPending: origin === null && isAsking };
    },
  });
}
