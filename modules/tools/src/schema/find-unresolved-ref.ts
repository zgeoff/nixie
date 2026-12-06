import type { Schema } from '@cfworker/json-schema';
import { findRefTarget } from './find-ref-target';

// cfworker meets a `$ref` only when a value reaches it, and the registry has to refuse a form whose
// schema cannot resolve one before a call does. Returns the first `$ref` among the nodes whose
// target the lookup, which `dereference` built, does not hold, or null.
export function findUnresolvedRef(
  refNodes: readonly Schema[],
  lookup: Readonly<Record<string, Schema | boolean>>,
): string | null {
  for (const node of refNodes) {
    const target = findRefTarget(node);

    if (target === undefined || lookup[target] === undefined) {
      return node.$ref ?? null;
    }
  }

  return null;
}
