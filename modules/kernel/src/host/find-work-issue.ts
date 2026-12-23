// Why start refuses a name for work with no action that an operation has too, or null. A rule on that
// name would speak of both.
export function findWorkIssue(
  works: ReadonlySet<string>,
  hasOperation: (name: string) => boolean,
): string | null {
  const clash = [...works].find((work) => hasOperation(work));

  return clash === undefined
    ? null
    : `${clash} names work that goes outside and an operation; rename one of them`;
}
