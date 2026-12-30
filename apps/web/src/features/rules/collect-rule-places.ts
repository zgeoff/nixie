import type { RuleInput } from './rule-form/types.ts';

export interface RulePlace {
  // the place as the rule form writes it, such as address sam@shop.example
  readonly text: string;
  readonly kind: string;

  // null for any place of the kind
  readonly id: string | null;
}

// Every place that a rule names, one by one.
export function collectRulePlaces(body: RuleInput): readonly RulePlace[] {
  const destinations = body.impact?.destinations;

  return destinations === undefined || destinations === 'none'
    ? []
    : destinations.flatMap((entry): RulePlace[] =>
        entry.in === undefined
          ? [{ text: entry.kind, kind: entry.kind, id: null }]
          : entry.in.map((id) => ({ text: `${entry.kind} ${id}`, kind: entry.kind, id })),
      );
}
