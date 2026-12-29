import { useQueries } from '@tanstack/react-query';
import { buildOperationKey } from '../../system/act/build-operation-query.ts';
import { useReadAct } from '../../system/act/use-read-act.ts';
import { useWebModules } from '../../system/modules/use-web-modules.ts';

export function useAgentTimedWork(agentID: string, isRetiring: boolean) {
  const modules = useWebModules();
  const read = useReadAct();

  const sources = isRetiring
    ? modules.flatMap((module) =>
        module.agentRetirement === undefined ? [] : [module.agentRetirement],
      )
    : [];

  const results = useQueries({
    queries: sources.map((source) => ({
      queryKey: [...buildOperationKey(source.operation), 'retirement', agentID],
      queryFn: () => source.read(read, agentID),
      refetchOnMount: 'always' as const,
    })),
  });

  return {
    groups: sources.flatMap((source, index) => {
      const items = results[index]?.data ?? [];

      return items.length === 0 ? [] : [{ label: source.label, items }];
    }),
    isLoading: results.some((result) => result.isPending || result.isFetching),
    failed: results.some((result) => result.isError),
    retry: () => {
      for (const result of results.filter((one) => one.isError)) {
        void result.refetch();
      }
    },
  };
}
