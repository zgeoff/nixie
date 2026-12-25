// How often the poll failed in a row with one token, and when it goes out again.
export interface PollRetry {
  // The action that connected the mailbox.
  readonly connectedBy: string;
  readonly failures: number;
  readonly retryAtMs: number;
}

const FIRST_WAIT_MS = 60_000;
const LONGEST_WAIT_MS = 60 * 60_000;

interface FailedPoll {
  readonly connectedBy: string;
  readonly nowMs: number;

  // How long the service asked to be left alone, or 0 when it asked for nothing.
  readonly askedMs: number;
}

// The wait doubles with each failure in a row, up to an hour, and is never shorter than the service asks.
export function buildPollRetry(previous: PollRetry | null, poll: FailedPoll): PollRetry {
  const failures = (previous?.failures ?? 0) + 1;

  const waitMs = Math.max(
    Math.min(FIRST_WAIT_MS * 2 ** (failures - 1), LONGEST_WAIT_MS),
    poll.askedMs,
  );

  return {
    connectedBy: poll.connectedBy,
    failures,
    retryAtMs: poll.nowMs + waitMs,
  };
}
