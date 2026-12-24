import type { JsonObject } from '@heynixie/kernel';
import { isRecord } from '@zgeoff/std';
import { collectArgumentForms } from './collect-argument-forms.ts';
import { isOpenForm } from './is-open-form.ts';

// Each argument that can hold free text, at any depth, or null for a form that takes arguments it doesn't
// name. A rule may read every other, such as a number or one of a few words that the form lists. An
// argument with no type counts as text. The form's references end, because nixie can check it.
export function collectTextArguments(form: JsonObject): readonly string[] | null {
  if (isOpenForm(form)) {
    return null;
  }

  const parts = form['$defs'] ?? form['definitions'];
  const known = isRecord(parts) ? parts : {};

  return [...collectArgumentForms(form)].flatMap(([name, forms]) =>
    forms.some((one) => canHoldText(one, known)) ? [name] : [],
  );
}

type Parts = Readonly<Record<string, unknown>>;

function canHoldText(form: unknown, parts: Parts): boolean {
  if (!isRecord(form)) {
    return form !== false;
  }

  if (typeof form['$ref'] === 'string') {
    return canHoldText(resolveRef(form, parts), parts);
  }

  if (Array.isArray(form['enum'])) {
    return form['enum'].some((value) => isNested(value));
  }

  if ('const' in form) {
    return isNested(form['const']);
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

function resolveRef(form: Parts, parts: Parts): unknown {
  const ref = form['$ref'];

  return typeof ref === 'string' ? parts[ref.slice(ref.lastIndexOf('/') + 1)] : undefined;
}

// A list or an object that the form spells out. No rule can compare one.
function isNested(value: unknown): boolean {
  return typeof value === 'object' && value !== null;
}

function collectBranches(form: Parts): readonly unknown[] {
  return ['anyOf', 'oneOf', 'allOf'].flatMap((key) => toList(form[key]));
}

function toList(value: unknown): readonly unknown[] {
  return Array.isArray(value) ? value : [];
}

function canListHoldText(form: Parts, parts: Parts): boolean {
  return [...toList(form['prefixItems']), form['items'] ?? true].some((item) =>
    [item].flat().some((one) => canHoldText(one, parts)),
  );
}

function canObjectHoldText(form: Parts, parts: Parts): boolean {
  const named = isRecord(form['properties']) ? Object.values(form['properties']) : [];

  // An object takes any other key too, unless its form says no.
  return [...named, form['additionalProperties'] ?? true].some((one) => canHoldText(one, parts));
}
