import { toErrorFields } from '@heynixie/logger';
import { SEND_WORKER } from '../constants.ts';
import type { SendRow, SendsDeps } from '../types.ts';

// Says which send's own code broke, though the send goes on as one whose outcome is unknown. The
// line leaves the error's message out, because it can quote what was sent.
export function writeBrokenLine(
  deps: SendsDeps,
  row: Pick<SendRow, 'action_id' | 'operation'>,
  error: unknown,
): void {
  deps.context.writeLine(
    'kernel.worker_failed',
    {
      worker: SEND_WORKER,
      actionID: row.action_id,
      operation: row.operation,
      ...toErrorFields(error),
    },
    'warn',
  );
}
