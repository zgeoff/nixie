import type { Schema } from '@cfworker/json-schema';
import { collectPartsForSameValue } from './collect-parts-for-same-value.ts';
import type { FormNodes } from './types.ts';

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
