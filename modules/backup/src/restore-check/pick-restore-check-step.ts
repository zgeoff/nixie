export const restoreCheckIntervalMs = 30 * 24 * 60 * 60 * 1000;

// A failed check is due again sooner, so a repaired backup shows green without waiting a month.
export const restoreCheckRetryMs = 24 * 60 * 60 * 1000;

// The backup job looks for a request on each pass, so a day without an answer means no job runs.
export const restoreCheckAnswerMs = 24 * 60 * 60 * 1000;

export interface LatestRestoreCheck {
  readonly requestedAt: number;
  readonly state: 'requested' | 'passed' | 'failed';
  readonly finishedAt: number | null;
}

export type RestoreCheckOutcomeRead =
  | { readonly status: 'none' }
  | { readonly status: 'fetched' }
  | { readonly status: 'failed'; readonly step: string };

export interface RestoreCheckFacts {
  readonly latest: LatestRestoreCheck | null;
  readonly hasPublishedSet: boolean;
  readonly outcome: RestoreCheckOutcomeRead;
  readonly nowMs: number;
}

export type RestoreCheckStep =
  | { readonly step: 'wait' }
  | { readonly step: 'request' }
  | { readonly step: 'check-copies' }
  | { readonly step: 'fail'; readonly detail: string };

export function pickRestoreCheckStep(facts: RestoreCheckFacts): RestoreCheckStep {
  const latest = facts.latest;

  if (latest?.state === 'requested') {
    if (facts.outcome.status === 'fetched') {
      return { step: 'check-copies' };
    }

    if (facts.outcome.status === 'failed') {
      return {
        step: 'fail',
        detail: `the backup job could not fetch the newest copies, at step ${facts.outcome.step}`,
      };
    }

    return facts.nowMs - latest.requestedAt > restoreCheckAnswerMs
      ? { step: 'fail', detail: 'the backup job did not answer the request within a day' }
      : { step: 'wait' };
  }

  if (!facts.hasPublishedSet) {
    return { step: 'wait' };
  }

  if (latest === null) {
    return { step: 'request' };
  }

  const waitMs = latest.state === 'failed' ? restoreCheckRetryMs : restoreCheckIntervalMs;

  return facts.nowMs - (latest.finishedAt ?? latest.requestedAt) >= waitMs
    ? { step: 'request' }
    : { step: 'wait' };
}
