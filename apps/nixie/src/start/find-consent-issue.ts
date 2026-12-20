// Why the consent config can't start on these operations, or null. A long wait on an operation no
// feature offers would never apply, so a renamed operation would quietly fall back to the short
// wait.
export function findConsentIssue(
  longQuestions: readonly string[],
  installed: readonly string[],
): string | null {
  const missing = longQuestions.filter((operation) => !installed.includes(operation));

  return missing.length === 0
    ? null
    : `the consent config waits 14 days for an answer about ${missing.join(', ')}, which no installed feature offers; install the feature, or take the operation off the list of long questions`;
}
