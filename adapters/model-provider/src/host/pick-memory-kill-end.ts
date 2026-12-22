import type { MemoryKillRead, ModelEvent } from '../types.ts';

// A guest that its sandbox's memory limit killed closes its channel like any other failed guest, so
// the sandbox's kill count, read before the request and after the channel ended, tells them apart. The
// loop shows the owner this sentence as it is.
export function pickMemoryKillEnd(
  end: ModelEvent,
  before: MemoryKillRead,
  after: MemoryKillRead,
  limitMiB: number,
): ModelEvent {
  if (end.kind !== 'failed' || before.kind !== 'count' || after.kind !== 'count') {
    return end;
  }

  if (after.kills <= before.kills) {
    return end;
  }

  return {
    ...end,
    error: 'out_of_memory',
    detail: `the guest ran out of memory in its ${String(limitMiB)} MiB sandbox`,
  };
}
