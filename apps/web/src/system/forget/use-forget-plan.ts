import type { OutputOf } from '@heynixie/contract';
import { useQuery } from '@tanstack/react-query';
import type { UseQueryResult } from '@tanstack/react-query';
import type { SubjectRef } from '../modules/types.ts';
import { useWebModules } from '../modules/use-web-modules.ts';
import { useNixieClient } from '../utils/use-nixie-client.ts';
import { readForgetPlan } from './read-forget-plan.ts';
import type { ForgetPlan } from './types.ts';

// What a forget would do, asked as the confirmation opens, again each time it opens again, and again
// when you open or hide private words meanwhile.
export function useForgetPlan(
  subject: SubjectRef,
  opened: OutputOf<'kernel.result'> | null = null,
): UseQueryResult<ForgetPlan> {
  const nixie = useNixieClient();
  const modules = useWebModules();

  return useQuery({
    queryKey: ['forget-plan', subject.type, subject.id, opened !== null],
    queryFn: () => readForgetPlan(nixie, modules, subject, opened),
    staleTime: Number.POSITIVE_INFINITY,
    gcTime: 0,

    // with no network each module fails or runs out of time, where a paused read would ask for ever
    networkMode: 'always',
  });
}
