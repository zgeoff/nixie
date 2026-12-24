import type { GateDecision, ToolOutcome } from '../../types.ts';

// What a use comes to when the model has instructions to read first, so nothing ran.
export function buildGatedOutcome(
  decision: Omit<Extract<GateDecision, { readonly kind: 'stop' }>, 'kind'>,
): ToolOutcome {
  return {
    kind: 'gated',
    text: decision.text,
    isError: true,
    sources: decision.sources,
    isPrivate: false,
    ...(decision.shownItems.length === 0 ? {} : { shownItems: decision.shownItems }),
  };
}
