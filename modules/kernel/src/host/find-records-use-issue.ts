// An action that changes nothing may record only what its own feature counts.
export function findRecordsUseIssue(
  feature: string,
  name: string,
  kinds: readonly string[],
): string | null {
  const foreign = kinds.find((kind) => !kind.startsWith(`${feature}.`));

  return foreign === undefined
    ? null
    : `${name} lists ${foreign} in recordsUse; name only ${feature}'s own event kinds there`;
}
