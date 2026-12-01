import type { ConnectionMissingScope } from '../types';

export interface CheckedScopes {
  readonly granted: readonly string[];
  readonly missing: readonly ConnectionMissingScope[];
}

// The scopes to keep after a check. A read can pass for a token that holds a narrower scope, such
// as one that Drive lets list its files, so a scope the connection's last check never saw stays
// missing until a consent grants it. A connection with no earlier check takes the report as it is.
export function collectCheckedScopes(
  report: CheckedScopes,
  previous: CheckedScopes,
): CheckedScopes {
  const seen = new Set([...previous.granted, ...previous.missing.map((entry) => entry.scope)]);

  if (seen.size === 0) {
    return report;
  }

  const isSeen = (scope: string): boolean => seen.has(scope);

  return {
    granted: report.granted.filter(isSeen),
    missing: [
      ...report.missing,
      ...report.granted
        .filter((scope) => !isSeen(scope))
        .map((scope) => ({ scope, reason: 'not_granted' as const })),
    ],
  };
}
