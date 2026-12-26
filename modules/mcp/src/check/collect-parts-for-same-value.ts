import type { Schema } from '@cfworker/json-schema';
import { findRefTarget } from './find-ref-target.ts';
import type { FormNodes } from './types.ts';

// The parts that check the same value as the node does, and not something inside it.
export function collectPartsForSameValue(
  node: Schema,
  form: FormNodes,
): readonly (Schema | boolean)[] {
  const target = node.$ref === undefined ? undefined : form.lookup[findRefTarget(node) ?? ''];
  const dependent = Object.values(node.dependencies ?? {}).filter((part) => !Array.isArray(part));

  return [
    target,
    ...(node.$recursiveRef === undefined ? [] : collectRecursiveTargets(form)),
    ...(node.allOf ?? []),
    ...(node.anyOf ?? []),
    ...(node.oneOf ?? []),
    node.not,
    node.if,
    node.then,
    node.else,
    ...Object.values(node.dependentSchemas ?? {}),
    ...dependent,
  ].filter((part) => part !== undefined);
}

// The way to the reference decides which part with an anchor it leads to, so each one counts, beside
// the form and each part with an address of its own.
function collectRecursiveTargets(form: FormNodes): readonly Schema[] {
  const named = form.nodes.filter(
    (node) => node.$recursiveAnchor === true || node.$id !== undefined,
  );

  return [...new Set([form.root, ...named])];
}
