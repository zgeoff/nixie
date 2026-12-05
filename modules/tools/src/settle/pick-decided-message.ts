import type { PolicyDecision } from '@heynixie/policy/rules';
import { renderCallCapRefusal } from '../cap/render-call-cap-refusal';
import { buildHoldCause } from '../policy-call/build-hold-cause';
import { isMemoryRuleAsk } from '../policy-call/build-memory-verdict';
import type { OpenRepeat, RegisteredTool, ToolCall, ToolRun } from '../types';
import { buildAskMessage } from './build-ask-message';
import { buildDeclinedMessage } from './build-declined-message';
import { buildMessage } from './build-message';
import type { Settled } from './types';

export interface DecidedFacts {
  readonly policy: PolicyDecision;
  readonly registered: RegisteredTool | null;
  readonly call: ToolCall;
  readonly run: ToolRun;

  // what the call record's transaction found
  readonly isCapped: boolean;
  readonly shortID: string | null;
  readonly declinedBy: string | null;
  readonly repeatOf: OpenRepeat | null;
}

// The result of a call that runs nothing: a call over its cap, a deny, or an ask that waits. Null
// when the call runs, or waits on an action that an earlier approval queued.
export function pickDecidedMessage(facts: DecidedFacts): Settled | null {
  const policy = facts.policy;

  if (facts.isCapped) {
    return buildMessage('denied', renderCallCapRefusal(facts.run, facts.call.tool), {
      source: 'owner_data',
    });
  }

  if (policy.decision.outcome === 'ask' && !isMemoryRuleAsk(policy)) {
    if (facts.repeatOf !== null && facts.registered !== null) {
      return null;
    }

    if (facts.declinedBy !== null) {
      return buildDeclinedMessage(facts.declinedBy);
    }

    return buildAskMessage(facts.shortID, buildHoldCause(policy));
  }

  if (policy.decision.outcome === 'deny' || facts.registered === null) {
    const sentence = policy.sentence ?? 'no rule allowed this call';

    // a deny of a rule or a fault prints its own sentence, and the others get a prefix
    const message = sentence.startsWith('Not allowed') ? sentence : `denied: ${sentence}`;

    // a registry or scope sentence repeats the tool name, which the model chose
    const isModelText = policy.decision.stage <= 2 && policy.decision.fault === undefined;

    return buildMessage('denied', message, { source: isModelText ? 'untrusted' : 'owner_data' });
  }

  return null;
}
