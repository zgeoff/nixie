// Why a run can't have these limits, or null. One on an operation that the run doesn't have limits
// nothing now, and holds once a feature brings that operation.
export function findMaxActionsIssue(maxActions: Readonly<Record<string, number>>): string | null {
  for (const [operation, max] of Object.entries(maxActions)) {
    if (!Number.isSafeInteger(max) || max < 1) {
      return `maxActions gives ${operation} ${String(max)}; give a whole number of 1 or more`;
    }
  }

  return null;
}
