import type { MemoryKillRead } from '@heynixie/sandbox';
import type { RequestEnd } from './run-loop-request';

// A guest that the sandbox's memory limit killed closes its channel like any other failed guest,
// so the kill count of the sandbox, read before and after the request, tells the two apart.
export function pickMemoryKillEnd(
  end: RequestEnd,
  before: MemoryKillRead,
  after: MemoryKillRead,
  memoryMiB: number,
): RequestEnd {
  if (end.kind !== 'guest_failed' || before.kind !== 'count' || after.kind !== 'count') {
    return end;
  }

  if (after.kills <= before.kills) {
    return end;
  }

  return {
    ...end,
    detail: `the guest ran out of memory in its ${String(memoryMiB)} MiB sandbox`,
  };
}
