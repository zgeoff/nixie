import { useQuery } from '@tanstack/react-query';
import {
  buildOperationKey,
  buildOperationQuery,
} from '../../../system/act/build-operation-query.ts';
import type { InboxID } from '../../../system/types.ts';
import { useNixieClient } from '../../../system/utils/use-nixie-client.ts';
import { collectHoldSubjects } from './collect-hold-subjects.ts';
import { pickStandingHold } from './pick-standing-hold.ts';
import { readHoldState } from './read-hold-state.ts';
import type { HoldState } from './types.ts';

// How the thread is held, or null until nixie has said. The inboxes are those of every agent that
// ever took part in it.
export function useHoldState(threadID: string, inboxIDs: readonly InboxID[]): HoldState | null {
  const nixie = useNixieClient();
  const status = useQuery(buildOperationQuery(nixie, 'kernel.status', {}));
  const subjects = collectHoldSubjects(threadID, inboxIDs);
  const hold = status.data === undefined ? null : pickStandingHold(status.data.holds, subjects);

  const state = useQuery({
    queryKey: [...buildOperationKey('kernel.activity'), 'hold', threadID, inboxIDs, hold],
    queryFn: () => (hold === null ? 'none' : readHoldState(nixie, hold, subjects)),
    enabled: hold !== null,
  });

  if (status.data === undefined) {
    return null;
  }

  return hold === null ? 'none' : (state.data ?? null);
}
