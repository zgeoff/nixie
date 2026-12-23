import type { UnwrittenKinds } from './types.ts';

// What is wrong with each kind that a projection or a worker names: it has no line in shapes.txt and
// no reason, or it has both. A reason for a kind that nothing names is wrong too.
export function collectKindIssues(
  kinds: readonly string[],
  lines: readonly string[],
  unwritten: UnwrittenKinds,
): readonly string[] {
  const written = new Set(lines.map((line) => line.split(' ', 1)[0]));
  const reasons = new Set(Object.keys(unwritten));

  return [
    ...kinds
      .filter((kind) => !written.has(kind) && !reasons.has(kind))
      .map((kind) => `${kind} has no line in shapes.txt and no reason; write it in the story`),
    ...[...reasons]
      .filter((kind) => written.has(kind))
      .map((kind) => `${kind} has a line in shapes.txt; remove its reason`),
    ...[...reasons]
      .filter((kind) => !kinds.includes(kind))
      .map((kind) => `${kind} has a reason, and nothing names it; remove its reason`),
  ];
}
