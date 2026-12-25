import { useQuery } from '@tanstack/react-query';
import type { UseQueryResult } from '@tanstack/react-query';
import { toSettledResult } from '@zgeoff/std';
import { use } from 'react';
import invariant from 'tiny-invariant';
import { runRead } from '../act/run-read.ts';
import { runWithinLimit } from '../act/run-within-limit.ts';
import { YouContext } from '../actors/you-context.ts';
import { useWebModules } from '../modules/use-web-modules.ts';
import { useNixieClient } from '../utils/use-nixie-client.ts';
import { pickLeftBehindText } from './pick-left-behind-text.ts';
import { pickProgramModule } from './pick-program-module.ts';

const limitMs = 5000;

export interface LeftBehind {
  // what stays in the assistant's transcript, or null for nothing
  readonly stays: string | null;

  // the module whose program the action ran or may have run, or null for none
  readonly ranBy: string | null;
}

// What a forget of the action may leave, read as the confirmation opens.
export function useLeftBehind(actionID: string): UseQueryResult<LeftBehind> {
  const you = use(YouContext);
  const nixie = useNixieClient();
  const modules = useWebModules();

  invariant(you, 'render inside the signed-in app, which knows who you are');

  return useQuery({
    queryKey: ['left-behind', actionID],
    queryFn: async () => {
      const read = await toSettledResult(
        runWithinLimit(nixie, { operation: 'kernel.activity', limitMs }, () =>
          runRead(nixie, 'kernel.activity', { actionID }),
        ),
      );

      const record = read.status === 'fulfilled' ? (read.value.records[0] ?? null) : null;

      return {
        stays: pickLeftBehindText(record, you.id, modules),
        ranBy: pickProgramModule(record?.operation ?? null, modules),
      };
    },
    staleTime: Number.POSITIVE_INFINITY,
    gcTime: 0,

    // with no network the read fails or runs out of time, where a paused one would never answer
    networkMode: 'always',
  });
}
