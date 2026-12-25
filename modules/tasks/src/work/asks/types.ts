import type { EndedAs } from '../messages/ended-as.ts';

// How a task that was asked ended, so that no answer will come.
export interface AskedEnding {
  readonly state: EndedAs;

  // The thread that stopped it, or null when none did.
  readonly stopperThreadID: string | null;
}
