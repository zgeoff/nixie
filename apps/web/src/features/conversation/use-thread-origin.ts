import { useQueries } from '@tanstack/react-query';
import { useReadAct } from '../../system/act/use-read-act.ts';
import type { AskedThread, ThreadOrigin } from '../../system/modules/types.ts';
import { useWebModules } from '../../system/modules/use-web-modules.ts';
import { buildSubjectNameKey } from '../../system/subjects/build-subject-name-key.ts';

export interface ThreadOriginRead {
  // whether a module that may own the thread has yet to answer
  readonly isPending: boolean;

  // null when no module says what page the thread has
  readonly origin: ThreadOrigin | null;
}

// What page shows a thread, from the module that owns it. A module that fails to answer counts as one
// that doesn't own it.
export function useThreadOrigin(asked: AskedThread): ThreadOriginRead {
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
      const origin = answers.find((answer) => (answer.data ?? null) !== null)?.data ?? null;

      return { origin, isPending: origin === null && answers.some((answer) => answer.isPending) };
    },
  });
}
