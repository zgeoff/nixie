// Why a run can't have these limits, or null. holds says whether the run has the operation.
export function findMaxActionsIssue(
  maxActions: Readonly<Record<string, number>>,
  holds: (operation: string) => boolean,
): string | null {
  for (const [operation, max] of Object.entries(maxActions)) {
    if (!holds(operation)) {
      return `maxActions names ${operation}, which the run does not have`;
    }

    if (!Number.isSafeInteger(max) || max < 1) {
      return `maxActions gives ${operation} ${String(max)}; give a whole number of 1 or more`;
    }
  }

  return null;
}
