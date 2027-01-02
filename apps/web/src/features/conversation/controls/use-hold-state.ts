import { useQuery } from '@tanstack/react-query';
import {
  buildOperationKey,
  buildOperationQuery,
} from '../../../system/act/build-operation-query.ts';
import { useNixieClient } from '../../../system/utils/use-nixie-client.ts';
import type { HeldThread } from './collect-thread-holds.ts';
import { pickStandingHold } from './pick-standing-hold.ts';
import { readHoldState } from './read-hold-state.ts';
import type { HoldState } from './types.ts';

// How the thread is held, or null until nixie has said.
export function useHoldState(thread: HeldThread): HoldState | null {
  const threadID = thread.threadID;
  const nixie = useNixieClient();
  const status = useQuery(buildOperationQuery(nixie, 'kernel.status', {}));
  const hold = status.data === undefined ? null : pickStandingHold(status.data.holds, thread);

  const state = useQuery({
    queryKey: [...buildOperationKey('kernel.activity'), 'hold', threadID, hold],
    queryFn: () => (hold === null ? 'none' : readHoldState(nixie, hold, threadID)),
    enabled: hold !== null,
  });

  if (status.data === undefined) {
    return null;
  }

  return hold === null ? 'none' : (state.data ?? null);
}
