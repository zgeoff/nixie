import { isSameWork } from './is-same-work.ts';
import type { AskingWork, Work } from './is-same-work.ts';

export interface Asked extends Work {
  readonly actorID: string;
}

export interface AskedBy extends AskingWork {
  readonly actorID: string;
}

// Whether the asker proposed it: the same actor, in the same work. What a caller lists as its own
// and what it may take back are both decided here, so neither reaches further than the other.
export function isAskedBy(asked: Asked, asker: AskedBy, workTypes: ReadonlySet<string>): boolean {
  return asked.actorID === asker.actorID && isSameWork(asked, asker, workTypes);
}
