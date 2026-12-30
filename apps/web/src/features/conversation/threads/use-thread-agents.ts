import type { ThreadAgentsRead } from '../../../system/modules/types.ts';
import { useWebModules } from '../../../system/modules/use-web-modules.ts';

export function useThreadAgents(): ThreadAgentsRead {
  const reads: ThreadAgentsRead[] = [];

  // The installed modules stay in the same order while the app runs.
  for (const module of useWebModules()) {
    if (module.useThreadAgents !== undefined) {
      reads.push(module.useThreadAgents());
    }
  }

  return {
    agents: reads.some((read) => read.agents !== undefined)
      ? reads.flatMap((read) => read.agents ?? [])
      : undefined,
    isError: reads.some((read) => read.isError),
    refetch: () => {
      for (const read of reads) {
        read.refetch();
      }
    },
  };
}
