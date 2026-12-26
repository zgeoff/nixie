import type { SubjectRef } from '@heynixie/kernel';
import type { ThreadRow } from '../state/read-thread-row.ts';
import { MAX_ACTIONS } from '../state/thread-schemas.ts';
import type { Followed } from '../state/thread-schemas.ts';
import { parseFollowed } from './pick-allowed.ts';

export interface RunLimit {
  readonly run: SubjectRef;
  readonly max: number;
}

type LimitFacts = Pick<ThreadRow, 'run_type' | 'run_id' | 'max_actions' | 'followed'>;

// The runs with limits that the thread's actions count toward: its own, and those of the threads it
// follows.
export function collectLimitedRuns(thread: LimitFacts): Followed['limits'] {
  const maxActions = MAX_ACTIONS.parse(JSON.parse(thread.max_actions));
  const followed = parseFollowed(thread)?.limits ?? [];

  if (thread.run_type === null || thread.run_id === null || Object.keys(maxActions).length === 0) {
    return followed;
  }

  return [...followed, { run: { type: thread.run_type, id: thread.run_id }, maxActions }];
}

// Each limit that one operation of the thread falls under.
export function collectRunLimits(
  limited: Followed['limits'],
  operation: string,
): readonly RunLimit[] {
  return limited.flatMap((entry) => {
    const max = Object.hasOwn(entry.maxActions, operation)
      ? entry.maxActions[operation]
      : undefined;

    return max === undefined ? [] : [{ run: entry.run, max }];
  });
}
