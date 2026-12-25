import type { JsonObject } from '@heynixie/kernel';
import { isRecord } from '@zgeoff/std';
import { findFormPart } from './find-form-part.ts';

// Whether a check against the form ends soon, and the form stays small with each reference filled in. A
// form that refers to itself, or to other parts over and over, could keep nixie busy for good on a
// small input. One that is too deep could end nixie's start, because each step takes room on the stack.
export function isBoundedForm(form: JsonObject): boolean {
  const { $defs: _parts, definitions: _olderParts, ...root } = form;

  // No reference may lead to a part, and nixie still reads it at each start.
  return isShallow(form, 0) && isWalkable(root, 0, { form, open: new Set(), size: 0 });
}

const MAX_DEPTH = 200;

function isShallow(value: unknown, depth: number): boolean {
  if (typeof value !== 'object' || value === null) {
    return true;
  }

  return depth < MAX_DEPTH && Object.values(value).every((item) => isShallow(item, depth + 1));
}

interface Walk {
  readonly form: JsonObject;

  // The references that lead to where the walk is.
  readonly open: Set<string>;
  size: number;
}

const MAX_SIZE = 5000;

// A text counts for one more with each hundred characters, because a reference can repeat a long one.
const TEXT_STEP = 100;

function isWalkable(value: unknown, depth: number, walk: Walk): boolean {
  walk.size += 1 + (typeof value === 'string' ? Math.floor(value.length / TEXT_STEP) : 0);

  if (walk.size > MAX_SIZE || depth > MAX_DEPTH) {
    return false;
  }

  if (Array.isArray(value)) {
    return value.every((item: unknown) => isWalkable(item, depth + 1, walk));
  }

  if (!isRecord(value)) {
    return true;
  }

  const ref = value['$ref'];

  return (
    Object.entries(value).every(([key, item]) => {
      walk.size += Math.floor(key.length / TEXT_STEP);

      return isWalkable(item, depth + 1, walk);
    }) &&
    (typeof ref !== 'string' || isRefWalkable(ref, depth + 1, walk))
  );
}

function isRefWalkable(ref: string, depth: number, walk: Walk): boolean {
  const part = findFormPart(walk.form, ref);

  if (part === undefined || walk.open.has(ref)) {
    return false;
  }

  walk.open.add(ref);

  const isEnding = isWalkable(part, depth, walk);

  walk.open.delete(ref);

  return isEnding;
}
