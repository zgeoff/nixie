import { useQuery } from '@tanstack/react-query';
import type { UseQueryResult } from '@tanstack/react-query';
import type { SubjectRef } from '../modules/types.ts';
import { useWebModules } from '../modules/use-web-modules.ts';
import { useNixieClient } from '../utils/use-nixie-client.ts';
import { readForgetPlan } from './read-forget-plan.ts';
import type { ForgetPlan } from './types.ts';

// What a forget would do, asked as the confirmation opens, and again each time it opens again.
export function useForgetPlan(subject: SubjectRef): UseQueryResult<ForgetPlan> {
  const nixie = useNixieClient();
  const modules = useWebModules();

  return useQuery({
    queryKey: ['forget-plan', subject.type, subject.id],
    queryFn: () => readForgetPlan(nixie, modules, subject),
    staleTime: Number.POSITIVE_INFINITY,
    gcTime: 0,

    // with no network each module fails or runs out of time, where a paused read would ask for ever
    networkMode: 'always',
  });
}
