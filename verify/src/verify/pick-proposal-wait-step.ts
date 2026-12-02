export type ProposalWaitStep =
  | { kind: 'accept' }
  | { kind: 'fail'; message: string }
  | { kind: 'sleep'; sleepMs: number };

const proposalPollMs = 200;

interface ProposalWaitInput {
  readonly refusal: string | null;
  readonly waitMs: number | undefined;
  readonly startedAtMs: number;
  readonly nowMs: number;
}

// A call with no `waitMs` reads once, so its one read ends the wait whatever the clock says.
export function pickProposalWaitStep(input: ProposalWaitInput): ProposalWaitStep {
  if (input.waitMs === undefined) {
    return input.refusal === null ? { kind: 'accept' } : { kind: 'fail', message: input.refusal };
  }

  const remainingMs = input.startedAtMs + input.waitMs - input.nowMs;

  if (input.refusal === null) {
    return remainingMs < 0
      ? {
          kind: 'fail',
          message: `the match came ${String(-remainingMs)} ms after the ${String(input.waitMs)} ms wait ran out`,
        }
      : { kind: 'accept' };
  }

  if (remainingMs <= 0) {
    return { kind: 'fail', message: input.refusal };
  }

  return { kind: 'sleep', sleepMs: Math.min(proposalPollMs, remainingMs) };
}
