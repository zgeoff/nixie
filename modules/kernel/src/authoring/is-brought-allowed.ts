import type { UseLimit } from './is-use-allowed.ts';

interface BroughtOperation {
  readonly name: string;
  readonly feature: string;

  // The feature that brings this one's, such as mcp.
  readonly broughtBy: string;
}

// Whether work under these limits may use an operation of a brought feature. A limit names the
// feature that brings it as its type, and lists brought features, such as garden, or single
// operations, such as garden.dig.
export function isBroughtAllowed(
  onlyUses: readonly UseLimit[],
  operation: BroughtOperation,
): boolean {
  return onlyUses.every(
    (limit) =>
      limit.type !== operation.broughtBy ||
      limit.in.includes(operation.name) ||
      limit.in.includes(operation.feature),
  );
}
