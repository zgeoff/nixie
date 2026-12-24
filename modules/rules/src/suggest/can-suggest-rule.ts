export interface SuggestFacts {
  readonly nowMs: number;

  // how many approvals suggest a rule, and what the window holds
  readonly approvals: number;
  readonly approvedCount: number;
  readonly rejectedCount: number;
  readonly hasOpenSuggestion: boolean;

  // when the quiet after a rejected or lapsed suggestion ends, or null for none
  readonly quietUntilMs: number | null;

  // whether the rules in force already decide each of the actions
  readonly isDecided: boolean;
}

export function canSuggestRule(facts: SuggestFacts): boolean {
  return (
    facts.approvedCount >= facts.approvals &&
    facts.rejectedCount === 0 &&
    !facts.hasOpenSuggestion &&
    !facts.isDecided &&
    (facts.quietUntilMs === null || facts.quietUntilMs < facts.nowMs)
  );
}
