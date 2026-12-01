import type { ConnectionMissingScope } from '../types';

export interface CheckedScopes {
  readonly granted: readonly string[];
  readonly missing: readonly ConnectionMissingScope[];
}

// A read can pass for a token that holds a narrower scope. So a scope the connection never held, or
// that an earlier check found not granted, stays missing until a consent grants it. A scope missing
// because its API was off clears once its read passes.
export function collectCheckedScopes(
  report: CheckedScopes,
  previous: CheckedScopes,
): CheckedScopes {
  if (previous.granted.length === 0 && previous.missing.length === 0) {
    return report;
  }

  const trusted = new Set([
    ...previous.granted,
    ...previous.missing
      .filter((entry) => entry.reason === 'api_disabled')
      .map((entry) => entry.scope),
  ]);

  const isTrusted = (scope: string): boolean => trusted.has(scope);

  return {
    granted: report.granted.filter(isTrusted),
    missing: [
      ...report.missing,
      ...report.granted
        .filter((scope) => !isTrusted(scope))
        .map((scope) => ({ scope, reason: 'not_granted' as const })),
    ],
  };
}
