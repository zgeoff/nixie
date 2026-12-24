import type { JsonObject } from '@heynixie/kernel';
import { isRecord } from '@zgeoff/std';

// Whether a check against the form ends soon. A form that refers to itself, or to other parts over and
// over, could keep nixie busy for good on a small input.
export function isBoundedForm(form: JsonObject): boolean {
  const { $defs, definitions, ...root } = form;
  const parts = $defs ?? definitions;

  return isWalkable(root, { parts: isRecord(parts) ? parts : {}, open: new Set(), count: 0 });
}

const MAX_PARTS = 5000;

interface Walk {
  readonly parts: Readonly<Record<string, unknown>>;

  // The references that lead to where the walk is.
  readonly open: Set<string>;
  count: number;
}

function isWalkable(value: unknown, walk: Walk): boolean {
  walk.count += 1;

  if (walk.count > MAX_PARTS) {
    return false;
  }

  if (Array.isArray(value)) {
    return value.every((item: unknown) => isWalkable(item, walk));
  }

  if (!isRecord(value)) {
    return true;
  }

  const ref = value['$ref'];

  if (typeof ref === 'string') {
    return isRefWalkable(ref, walk);
  }

  return Object.values(value).every((item) => isWalkable(item, walk));
}

function isRefWalkable(ref: string, walk: Walk): boolean {
  const name = /^#\/(?:\$defs|definitions)\/(?<name>[^/~%]+)$/u.exec(ref)?.groups?.['name'];

  // The whole form, a part inside a part and a name with escapes have no plain target here.
  if (name === undefined || walk.open.has(name)) {
    return false;
  }

  walk.open.add(name);

  const isEnding = isWalkable(walk.parts[name], walk);

  walk.open.delete(name);

  return isEnding;
}
