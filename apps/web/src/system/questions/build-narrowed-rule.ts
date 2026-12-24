import type { RuleBody } from '../rule-form/types.ts';

// The rule without the places that you unticked, or null when none is left: a rule that names no place
// covers every place, which is more than you ticked.
export function buildNarrowedRule(body: RuleBody, unticked: ReadonlySet<string>): RuleBody | null {
  const destinations = body.impact?.destinations;

  if (destinations === undefined || destinations === 'none') {
    return null;
  }

  const kept = destinations.flatMap((entry) => {
    if (entry.in === undefined) {
      return unticked.has(entry.kind) ? [] : [entry];
    }

    const places = entry.in.filter((id) => !unticked.has(`${entry.kind} ${id}`));

    return places.length === 0 ? [] : [{ ...entry, in: places }];
  });

  return kept.length === 0 ? null : { ...body, impact: { ...body.impact, destinations: kept } };
}
