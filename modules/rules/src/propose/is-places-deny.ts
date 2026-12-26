import type { MatchFields, RuleBody } from '../types.ts';

// Whether a rule refuses places and reads nothing else of an action but what every run of a task shares.
export function isPlacesDeny(body: RuleBody): boolean {
  return (
    body.ruling === 'deny' &&
    body.condition === undefined &&
    Array.isArray(body.impact?.destinations) &&
    [body, ...(body.except ?? [])].every((fields) => isPlacesAtMost(fields))
  );
}

function isPlacesAtMost(fields: MatchFields): boolean {
  const { destinations: _destinations, ...impact } = fields.impact ?? {};

  return (
    fields.checks === undefined && fields.uses === undefined && Object.keys(impact).length === 0
  );
}
