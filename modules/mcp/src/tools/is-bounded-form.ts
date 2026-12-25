import type { JsonObject } from '@heynixie/kernel';
import { isRecord } from '@zgeoff/std';
import { FORMS, FORM_MAPS, MAX_DEPTH } from './constants.ts';
import { findFormPart } from './find-form-part.ts';
import { isShallow } from './is-shallow.ts';

// Whether the form is small, both as the server gave it and with each reference filled in, as whoever
// shows it does. A form whose parts name others over and over could keep nixie busy for good. A part
// that leads back to itself is filled in once.
export function isBoundedForm(form: JsonObject): boolean {
  const { $defs: _parts, definitions: _olderParts, ...root } = form;

  // No reference may lead to a part, and nixie still reads each one at every start.
  return isShallow(form) && isSmall(form, null) && isSmall(root, form);
}

// Counts what each reference leads to as well, when it gets the form that holds the parts.
function isSmall(value: JsonObject, form: JsonObject | null): boolean {
  return isWalkable(value, 0, { form, open: new Set(['#']), size: 0 });
}

interface Walk {
  readonly form: JsonObject | null;

  // The references that lead to where the walk is.
  readonly open: Set<string>;
  size: number;
}

const MAX_SIZE = 5000;

function isWalkable(value: unknown, depth: number, walk: Walk): boolean {
  walk.size += 1;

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
    Object.entries(value).every(([key, item]) => isKeywordWalkable(key, item, depth + 1, walk)) &&
    (typeof ref !== 'string' || isRefWalkable(ref, depth + 1, walk))
  );
}

function isKeywordWalkable(key: string, value: unknown, depth: number, walk: Walk): boolean {
  if (FORM_MAPS.has(key) && isRecord(value)) {
    walk.size += getWeight(Object.keys(value));

    return Object.values(value).every((form) => isWalkable(form, depth + 1, walk));
  }

  if (FORMS.has(key)) {
    return isWalkable(value, depth, walk);
  }

  // Any other keyword holds plain values, and one that looks like a reference is none.
  walk.size += getWeight(value);

  return walk.size <= MAX_SIZE;
}

// A text counts for one more with each hundred characters, because a reference can repeat a long one.
const TEXT_STEP = 100;

function getWeight(value: unknown): number {
  if (typeof value === 'string') {
    return 1 + Math.floor(value.length / TEXT_STEP);
  }

  return typeof value === 'object' && value !== null
    ? Object.entries(value).reduce(
        (sum, [key, item]) => sum + Math.floor(key.length / TEXT_STEP) + getWeight(item),
        1,
      )
    : 1;
}

function isRefWalkable(ref: string, depth: number, walk: Walk): boolean {
  const part = walk.form === null || walk.open.has(ref) ? undefined : findFormPart(walk.form, ref);

  if (part === undefined) {
    return true;
  }

  walk.open.add(ref);

  const isEnding = isWalkable(part, depth, walk);

  walk.open.delete(ref);

  return isEnding;
}
