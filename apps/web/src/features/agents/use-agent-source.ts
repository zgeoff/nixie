import { useQuery } from '@tanstack/react-query';
import { buildOperationKey } from '../../system/act/build-operation-query.ts';
import { useReadAct } from '../../system/act/use-read-act.ts';
import { useWebModules } from '../../system/modules/use-web-modules.ts';
import type { AgentSource } from './types.ts';

export function useAgentSource<Value>(source: AgentSource<Value> | undefined) {
  const read = useReadAct();
  const modules = useWebModules();

  const installed =
    source !== undefined &&
    modules.some((module) => module.needs?.includes(source.operation) === true);

  const queryKey =
    source === undefined
      ? ['no-agent-source']
      : [...buildOperationKey(source.operation), 'agent-choices'];

  const query = useQuery({
    queryKey,
    queryFn: () => source?.read(read) ?? null,
    enabled: installed,
    retry: false,
    meta: { hidesOldOnFailure: true },
  });

  return { installed, query };
}
