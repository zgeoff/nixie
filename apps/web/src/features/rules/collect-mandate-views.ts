import type { ListedMandate, ListedRule } from './types.ts';

export interface MandateView {
  readonly mandate: ListedMandate;

  // the mandate's rules that the list of rules holds, which each have a page
  readonly rules: readonly ListedRule[];
}

export interface RuleGroups {
  readonly inForce: readonly MandateView[];
  readonly others: readonly MandateView[];

  // the rules that no listed mandate holds
  readonly rest: readonly ListedRule[];
}

// Puts each rule under its mandate, with the mandates in force apart from the others.
export function collectMandateViews(
  mandates: readonly ListedMandate[],
  rules: readonly ListedRule[],
): RuleGroups {
  const listed = new Set(mandates.map((mandate) => mandate.mandate));

  const views = mandates.map((mandate) => ({
    mandate,
    rules: rules.filter((rule) => rule.mandateID !== null && rule.mandateID === mandate.mandate),
  }));

  return {
    inForce: views.filter((view) => view.mandate.state === 'active'),
    others: views.filter((view) => view.mandate.state !== 'active'),
    rest: rules.filter((rule) => rule.mandateID === null || !listed.has(rule.mandateID)),
  };
}
