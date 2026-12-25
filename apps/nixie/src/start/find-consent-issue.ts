// Why the consent config can't start on these operations, or null. A long wait on a name that its
// feature doesn't offer would never apply, so a renamed operation would quietly fall back to the short
// wait. A feature that is left out asks nothing, so its long waits stay on the list.
export function findConsentIssue(
  longQuestions: readonly string[],
  installed: readonly string[],
): string | null {
  const owners = new Set(installed.map((operation) => pickOwner(operation)));

  const missing = longQuestions.filter(
    (operation) => owners.has(pickOwner(operation)) && !installed.includes(operation),
  );

  return missing.length === 0
    ? null
    : `the consent config sets a longer wait for an answer about ${missing.join(', ')}, which the installed feature of that name doesn't offer; correct the name, or take it off the list of long questions`;
}

// The feature that an operation's name starts with.
function pickOwner(operation: string): string | undefined {
  return operation.split('.', 1)[0];
}
