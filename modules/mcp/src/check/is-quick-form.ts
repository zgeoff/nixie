import type { Schema } from '@cfworker/json-schema';
import { findRefTarget } from './find-ref-target.ts';

type Lookup = Readonly<Record<string, Schema | boolean>>;

export interface FormNodes {
  readonly root: Schema;
  readonly nodes: readonly Schema[];
  readonly lookup: Lookup;
}

// The parts of a form that one value may be checked against.
const MAX_PARTS = 5000;

// Whether each part of a form checks one value in few steps. cfworker follows each reference as often
// as it meets it, so parts that name the next one twice double the work at each step, and one that
// leads back to itself for the same value never ends.
export function isQuickForm(form: FormNodes): boolean {
  // Null stands for a part that is still being counted.
  const counts = new Map<Schema, number | null>();

  return form.nodes.every((node) => countParts(node, form, counts) <= MAX_PARTS);
}

function countParts(
  node: Schema | boolean,
  form: FormNodes,
  counts: Map<Schema, number | null>,
): number {
  if (typeof node === 'boolean') {
    return 1;
  }

  const known = counts.get(node);

  if (known !== undefined) {
    return known ?? Number.POSITIVE_INFINITY;
  }

  counts.set(node, null);

  const count = collectPartsForSameValue(node, form).reduce<number>(
    (sum, part) => sum + countParts(part, form, counts),
    1,
  );

  counts.set(node, count);

  return count;
}

// The parts that check the same value as the node does, and not something inside it.
function collectPartsForSameValue(node: Schema, form: FormNodes): readonly (Schema | boolean)[] {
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
