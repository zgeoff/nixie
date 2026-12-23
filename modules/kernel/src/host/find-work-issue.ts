import type { InstalledOperation } from '../kernel-parts.ts';

// Why start refuses a name for work with no action, or null. An operation has the name too, or lists it
// among its effects, so a rule on it would speak of both.
export function findWorkIssue(
  works: ReadonlySet<string>,
  operations: readonly Pick<InstalledOperation, 'name' | 'effects'>[],
): string | null {
  const taken = new Set(operations.flatMap((operation) => [operation.name, ...operation.effects]));

  const clash = [...works].find((work) => taken.has(work));

  return clash === undefined
    ? null
    : `${clash} names work that goes outside and an operation; rename one of them`;
}
