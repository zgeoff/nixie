import type { RuleInput } from './rule-form/types.ts';

// The rule without the places that you unticked, or null when it would cover more than it did. A rule
// that names no place covers every place, and one that names no site allows contact with any site.
export function buildNarrowedRule(
  body: RuleInput,
  unticked: ReadonlySet<string>,
): RuleInput | null {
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

  const isWider =
    kept.length === 0 ||
    (destinations.some((entry) => isSite(entry.kind)) && !kept.some((entry) => isSite(entry.kind)));

  return isWider ? null : { ...body, impact: { ...body.impact, destinations: kept } };
}

function isSite(kind: string): boolean {
  return kind === 'host' || kind === 'origin';
}
