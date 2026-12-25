import type { ListedCall } from '../types.ts';

// A call that you started and hung up, as calls.list gives it.
export function buildMockListedCall(options: Partial<ListedCall> = {}): ListedCall {
  return {
    callID: 'call-1',
    threadID: 'calls/call-1',
    startedBy: 'user',
    openedAtMs: 1_800_000_000_000,
    minutes: 2,
    endedBy: 'you',
    endedAtMs: 1_800_000_090_000,
    reason: null,
    ...options,
  };
}
