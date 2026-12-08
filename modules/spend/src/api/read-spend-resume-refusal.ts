import type { ResumeRefusal } from '@heynixie/api';
import { formatSpendStopRefusal } from '../stop/format-spend-stop-refusal';
import { readSpendStop } from '../stop/read-spend-stop';
import type { SpendContext } from '../types';

// The declared error that refuses a Resume while the spending stop stands, with the way the stop
// clears, or null when no stop stands. A Resume never restarts turns while the stop stands, whatever the
// pause's cause.
export async function readSpendResumeRefusal(context: SpendContext): Promise<ResumeRefusal | null> {
  const stop = await readSpendStop(context);

  if (stop.state === 'clear') {
    return null;
  }

  return { code: 'SPEND_STOP_STANDS', message: formatSpendStopRefusal(stop) };
}
