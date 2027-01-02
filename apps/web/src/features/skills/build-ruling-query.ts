import { runRead } from '../../system/act/run-read.ts';
import type { NixieClient } from '../../system/types.ts';

// The record of the action behind a notice. What an action that is done records never changes, so
// this key stays out of the live reads, which read the activity again on every event.
export function buildRulingQuery(nixie: NixieClient, actionID: string) {
  return {
    queryKey: ['skill-notice-ruling', actionID],
    queryFn: () => runRead(nixie, 'kernel.activity', { actionID }),
    staleTime: Number.POSITIVE_INFINITY,
  };
}
