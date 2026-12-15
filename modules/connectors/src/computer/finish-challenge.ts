import type { ComputerRequest } from '@heynixie/wire/computer';
import type { ComputerToolOptions } from './computer-tool-options';
import type { ComputerCallInput, ComputerOutcome } from './run-computer-call';

// why a challenge reached the assistant's result instead of being solved
export type ChallengeReason = 'not_configured' | 'unsupported' | 'failed' | 'timeout' | 'balance';

// how long a solve may take inside the tool call that found the challenge
const solveWaitMs = 60_000;

type SendCall = (
  options: ComputerToolOptions,
  input: ComputerCallInput,
) => Promise<ComputerOutcome>;

// Takes the outcome of a computer call and, when its tab shows a widget a solver can answer,
// solves it out of the assistant's sight: the solver answers, the guest injects the token, and
// the page is read again, so the tool result shows the answered page.
export async function finishChallenge(
  options: ComputerToolOptions,
  input: ComputerCallInput,
  outcome: ComputerOutcome,
  send: SendCall,
): Promise<ComputerOutcome> {
  if (
    outcome.kind !== 'reply' ||
    (outcome.reply.kind !== 'page' && outcome.reply.kind !== 'screenshot')
  ) {
    return outcome;
  }

  const challenge = outcome.reply.challenge;

  if (challenge === null) {
    return outcome;
  }

  if (challenge.kind === 'other') {
    return { ...outcome, challengeReason: 'unsupported' };
  }

  const solver = options.solver;

  if (solver === undefined) {
    return { ...outcome, challengeReason: 'not_configured' };
  }

  // while a person holds the desktop, the tab is theirs: the challenge line alone reaches the
  // assistant, and the solve waits for a call no hold covers
  if (options.computer.takeover.isHeld()) {
    return outcome;
  }

  const solution = await solver.solveWidget({
    family: challenge.family,
    siteKey: challenge.siteKey,
    pageURL: challenge.pageURL,
    waitMs: solveWaitMs,
  });

  if (solution.kind !== 'solved') {
    return { ...outcome, challengeReason: solution.kind };
  }

  // the hold is checked again here, because a person who took the desktop during the solve owns the
  // tab again: the token is dropped and the tab is left to them
  if (options.computer.takeover.isHeld()) {
    return outcome;
  }

  const injected = await send(options, {
    run: input.run,
    namedURL: null,
    timeoutMs: input.timeoutMs,
    request: { op: 'injectSolution', tab: outcome.reply.tab, token: solution.token },
  });

  if (injected.kind !== 'reply' || injected.reply.kind !== 'injected') {
    return { ...outcome, challengeReason: 'failed' };
  }

  const reread = await send(options, {
    ...input,
    request: pickRefreshRequest(input.request, outcome.reply.tab, outcome.reply.kind),
  });

  if (
    reread.kind === 'refused' ||
    (reread.reply.kind !== 'page' && reread.reply.kind !== 'screenshot')
  ) {
    return { ...outcome, challengeReason: 'failed' };
  }

  if (reread.reply.challenge !== null) {
    return { ...outcome, challengeReason: 'failed' };
  }

  if (outcome.reply.kind === 'page' && reread.reply.kind === 'page') {
    return {
      kind: 'reply',
      reply: { ...reread.reply, isDiskNew: outcome.reply.isDiskNew },
    };
  }

  return reread;
}

// The request that reads the tab again after a solve. A screenshot is taken again as it was; a
// page read keeps its own mode, and everything else is read in the mode a fresh page read uses.
function pickRefreshRequest(
  request: ComputerRequest,
  tab: string,
  kind: 'page' | 'screenshot',
): ComputerRequest {
  if (kind === 'screenshot') {
    return request.op === 'screenshot' ? request : { op: 'read', tab, mode: 'snapshot' };
  }

  return request.op === 'read' ? { ...request, tab } : { op: 'read', tab, mode: 'snapshot' };
}
