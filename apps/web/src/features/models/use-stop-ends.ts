import { useQueries } from '@tanstack/react-query';
import { buildOperationKey } from '../../system/act/build-operation-query.ts';
import { useReadAct } from '../../system/act/use-read-act.ts';
import { useWebModules } from '../../system/modules/use-web-modules.ts';

// What ends now if the account stops doing these things, such as "your call", or null for nothing. A
// feature that fails to answer counts as one with nothing to end.
export function useStopEnds(connectionID: string, purposes: readonly string[]): string | null {
  const read = useReadAct();

  const uses = useWebModules().flatMap((module) =>
    module.accountUse !== undefined && purposes.includes(module.accountUse.purpose)
      ? [module.accountUse]
      : [],
  );

  return useQueries({
    queries: uses.map((use) => ({
      // under the feature's own read, so an event that changes the read asks again
      queryKey: [...buildOperationKey(use.read), 'stop-ends', use.purpose, connectionID],
      queryFn: () => use.describeStop?.(connectionID, read) ?? Promise.resolve(null),
      meta: { hidesOldOnFailure: true },
    })),
    combine: (answers) => {
      const ends = answers.flatMap((answer) =>
        answer.data === undefined || answer.data === null ? [] : [answer.data],
      );

      return ends.length === 0 ? null : ends.join(' and ');
    },
  });
}
