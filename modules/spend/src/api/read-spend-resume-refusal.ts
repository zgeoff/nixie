import { spendStopStandsError } from '@heynixie/contract';
import { ORPCError } from '@orpc/server';
import { formatSpendStopRefusal } from '../stop/format-spend-stop-refusal';
import { readSpendStop } from '../stop/read-spend-stop';
import type { SpendContext } from '../types';

// The error that refuses a Resume while the spending stop stands, with the way the stop clears, or
// null when no stop stands. A Resume never restarts turns while the stop stands, whatever the
// pause's cause.
export async function readSpendResumeRefusal(context: SpendContext): Promise<Error | null> {
  const stop = await readSpendStop(context);

  if (stop.state === 'clear') {
    return null;
  }

  return new ORPCError('SPEND_STOP_STANDS', {
    defined: true,
    status: spendStopStandsError.status,
    message: formatSpendStopRefusal(stop),
  });
}
