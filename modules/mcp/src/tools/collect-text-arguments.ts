import type { JsonObject } from '@heynixie/kernel';
import { isRecord } from '@zgeoff/std';
import { collectArgumentForms } from './collect-argument-forms.ts';
import { findFormPart } from './find-form-part.ts';

// Each argument that can hold free text, at any depth. A rule may read every other, such as a number
// or one of a few words that the form lists. An argument with no type counts as text. The form's
// references end, because nixie can check it.
export function collectTextArguments(form: JsonObject): readonly string[] {
  return [...collectArgumentForms(form)].flatMap(([name, forms]) =>
    forms.some((one) => canHoldText(one, form)) ? [name] : [],
  );
}

function canHoldText(part: unknown, form: JsonObject): boolean {
  if (!isRecord(part)) {
    return part !== false;
  }

  if (typeof part['$ref'] === 'string') {
    return canHoldText(findFormPart(form, part['$ref']), form);
  }

  if (Array.isArray(part['enum'])) {
    return part['enum'].some((value) => isNested(value));
  }

  if ('const' in part) {
    return isNested(part['const']);
  }

  // A type that is named twice would double the work at each level.
  const types = [...new Set([part['type']].flat())];

  if (types.every((type) => type === undefined)) {
    const branches = collectBranches(part);

    return branches.length === 0 || branches.some((branch) => canHoldText(branch, form));
  }

  return types.some((type) => {
    if (type === 'array') {
      return canListHoldText(part, form);
    }

    return type === 'string' || (type === 'object' && canObjectHoldText(part, form));
  });
}

// A list or an object that the form spells out. No rule can compare one.
function isNested(value: unknown): boolean {
  return typeof value === 'object' && value !== null;
}

type Part = Readonly<Record<string, unknown>>;

function collectBranches(part: Part): readonly unknown[] {
  return ['anyOf', 'oneOf', 'allOf'].flatMap((key) => toList(part[key]));
}

function toList(value: unknown): readonly unknown[] {
  return Array.isArray(value) ? value : [];
}

function canListHoldText(part: Part, form: JsonObject): boolean {
  return [...toList(part['prefixItems']), part['items'] ?? true].some((item) =>
    [item].flat().some((one) => canHoldText(one, form)),
  );
}

function canObjectHoldText(part: Part, form: JsonObject): boolean {
  const named = isRecord(part['properties']) ? Object.values(part['properties']) : [];

  // An object takes any other key too, unless its form says no.
  return [...named, part['additionalProperties'] ?? true].some((one) => canHoldText(one, form));
}
