import type { Effect, PolicyDecision } from '@heynixie/policy/rules';
import { alwaysAskEffects } from '@heynixie/policy/rules';
import { mintBlockID, renderFenced } from '@heynixie/wire/text';

// The one line that tells the model why a call waits. A rule's ID is owner-written, and an effect
// is a name from nixie's own list. A destination can come from a server or a page, so it sits
// inside the untrusted fence.
export function buildHoldCause(policy: PolicyDecision): string | null {
  const decision = policy.decision;
  const effects: readonly Effect[] = policy.effects ?? [];
  const ruleID = decision.rule?.id;
  const effectList = effects.length === 0 ? 'none' : effects.join(', ');

  if (decision.cause === 'ask_rule' && ruleID !== undefined) {
    return `Held by the rule \`${ruleID}\`, which asks for calls with the effects ${effectList}; an ask rule outranks any allow rule that also matches.`;
  }

  if (decision.cause === 'condition_error' && ruleID !== undefined) {
    return `Held because the condition of the rule \`${ruleID}\` failed to run, so the call asks. Its effects are ${effectList}.`;
  }

  if (decision.cause === 'always_ask') {
    const asking = effects.filter((effect) => alwaysAskEffects.has(effect));

    // a tool can ask for this one call on its own, with no effect that always asks
    return asking.length === 0
      ? 'Held because this call always asks, whatever a rule says.'
      : `Held because the effect ${asking.join(', ')} always asks, and no allow rule lifts it.`;
  }

  if (decision.cause === 'no_rule') {
    const reached = decision.destinations.map((destination) => destination.value);

    return reached.length === 0
      ? `Held because no allow rule matched. The call's effects are ${effectList}.`
      : `Held because no allow rule covers every destination of the call, ${renderOutside(reached.join(', '))}. The call's effects are ${effectList}.`;
  }

  return null;
}

function renderOutside(text: string): string {
  return renderFenced({
    tag: 'tool-result',
    attributes: { source: 'untrusted' },
    text,
    fence: mintBlockID(),
    inline: true,
  });
}
