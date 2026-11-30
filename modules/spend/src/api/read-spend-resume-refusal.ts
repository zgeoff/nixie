import { formatSpendStopRefusal } from '../stop/format-spend-stop-refusal';
import { readSpendStop } from '../stop/read-spend-stop';
import type { SpendContext } from '../types';

// The message of the refusal while the spending stop stands, or null when it does not. A Resume
// never restarts turns while the stop stands, whatever the pause's cause.
export async function readSpendResumeRefusal(context: SpendContext): Promise<string | null> {
  const stop = await readSpendStop(context);

  return stop.state === 'clear' ? null : formatSpendStopRefusal(stop);
}
