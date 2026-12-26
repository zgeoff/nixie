import type { Schema } from '@cfworker/json-schema';
import { findRefTarget } from './find-ref-target.ts';

// cfworker meets a `$ref` only when a value reaches it, and a listing has to refuse a form that can't
// resolve one before a call does. Returns the first `$ref` among the nodes whose target the lookup,
// which `dereference` built, does not hold, or null.
export function findUnresolvedRef(
  nodes: readonly Schema[],
  lookup: Readonly<Record<string, Schema | boolean>>,
): string | null {
  const unresolved = nodes.find(
    (node) => node.$ref !== undefined && lookup[findRefTarget(node) ?? ''] === undefined,
  );

  return unresolved?.$ref ?? null;
}
