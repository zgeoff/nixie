import { defaultSettlesWithinMs } from './constants.ts';
import { isSendAway } from './is-send-away.ts';
import type { SendRow, SendsDeps } from './types.ts';

// When the worker looks at a send whose latest attempt ended then. Only a probe needs the wait, and
// an operation that is away may have one.
export function resolveProbeAt(
  deps: Pick<SendsDeps, 'context'>,
  row: Pick<SendRow, 'brought_by' | 'operation'>,
  endedAtMs: number,
  nowMs: number,
): number {
  const send = deps.context.operations.get(row.operation)?.operation.send;

  return send?.probe !== undefined || isSendAway(deps.context.operations, row)
    ? Math.max(nowMs, endedAtMs + (send?.settlesWithinMs ?? defaultSettlesWithinMs))
    : nowMs;
}
