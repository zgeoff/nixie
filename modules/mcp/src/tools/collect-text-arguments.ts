import type { JsonObject } from '@heynixie/kernel';
import { isRecord } from '@zgeoff/std';

// Each argument at the top of a tool's form that can hold text, inside an object, a list or a reference
// too. A rule may read every other, such as a number. An argument with no type counts as text. The form
// is one that nixie can check, so its references end.
export function collectTextArguments(form: JsonObject): readonly string[] {
  const parts = form['$defs'] ?? form['definitions'];
  const known = isRecord(parts) ? parts : {};

  return [...collectArguments(form, known)].flatMap(([name, forms]) =>
    forms.some((one) => canHoldText(one, known)) ? [name] : [],
  );
}

type Parts = Readonly<Record<string, unknown>>;

// The forms of each argument, from every part of the whole form that names arguments.
function collectArguments(form: unknown, parts: Parts): ReadonlyMap<string, readonly unknown[]> {
  const found = new Map<string, readonly unknown[]>();

  const add = (name: string, forms: readonly unknown[]) => {
    found.set(name, [...(found.get(name) ?? []), ...forms]);
  };

  if (!isRecord(form)) {
    return found;
  }

  if (isRecord(form['properties'])) {
    for (const [name, one] of Object.entries(form['properties'])) {
      add(name, [one]);
    }
  }

  const joined = [resolveRef(form, parts), ...collectBranches(form)];

  for (const branch of joined) {
    for (const [name, forms] of collectArguments(branch, parts)) {
      add(name, forms);
    }
  }

  return found;
}

function resolveRef(form: Parts, parts: Parts): unknown {
  const ref = form['$ref'];

  return typeof ref === 'string' ? parts[ref.slice(ref.lastIndexOf('/') + 1)] : undefined;
}

function collectBranches(form: Parts): readonly unknown[] {
  return ['anyOf', 'oneOf', 'allOf'].flatMap((key) => {
    const listed = form[key];

    return Array.isArray(listed) ? listed : [];
  });
}

function canHoldText(form: unknown, parts: Parts): boolean {
  if (!isRecord(form)) {
    return form !== false;
  }

  if (typeof form['$ref'] === 'string') {
    return canHoldText(resolveRef(form, parts), parts);
  }

  if (Array.isArray(form['enum'])) {
    return form['enum'].some((value) => isTextual(value));
  }

  if ('const' in form) {
    return isTextual(form['const']);
  }

  const types = [form['type']].flat();

  if (types.every((type) => type === undefined)) {
    const branches = collectBranches(form);

    return branches.length === 0 || branches.some((branch) => canHoldText(branch, parts));
  }

  return types.some((type) => {
    if (type === 'array') {
      return canListHoldText(form, parts);
    }

    return type === 'string' || (type === 'object' && canObjectHoldText(form, parts));
  });
}

function isTextual(value: unknown): boolean {
  return typeof value === 'string' || (typeof value === 'object' && value !== null);
}

function canListHoldText(form: Parts, parts: Parts): boolean {
  const listed = Array.isArray(form['prefixItems']) ? form['prefixItems'] : [];

  return [...listed, form['items'] ?? true].some((item) =>
    [item].flat().some((one) => canHoldText(one, parts)),
  );
}

function canObjectHoldText(form: Parts, parts: Parts): boolean {
  const named = isRecord(form['properties']) ? Object.values(form['properties']) : [];

  // An object takes any other key too, unless its form says no.
  return [...named, form['additionalProperties'] ?? true].some((one) => canHoldText(one, parts));
}
