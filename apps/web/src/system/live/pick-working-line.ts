import type { InboxID, LiveEvent } from '../types.ts';

const WORKING_LINE_NAME = 'workingline';

// The thread's working line after the event, or null for none. nixie sends it again to a stream that
// opens in the middle of a turn.
export function pickWorkingLine(
  current: string | null,
  event: LiveEvent,
  threadID: InboxID | null,
): string | null {
  if (event.kind === 'opened') {
    return null;
  }

  if (event.kind !== 'preview' || event.preview.threadID !== threadID) {
    return current;
  }

  if (event.preview.kind === 'turn-ended') {
    return null;
  }

  if (event.preview.kind !== 'feature' || event.preview.name !== WORKING_LINE_NAME) {
    return current;
  }

  return typeof event.preview.value === 'string' ? event.preview.value : null;
}
