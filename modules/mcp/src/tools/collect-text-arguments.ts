import type { JsonObject } from '@heynixie/kernel';
import { isRecord } from '@zgeoff/std';
import { collectArgumentForms } from './collect-argument-forms.ts';
import { findFormPart } from './find-form-part.ts';

// Each argument that can hold free text, at any depth. A rule may read every other, such as a number
// or one of a few words that the form lists. An argument with no type counts as text.
export function collectTextArguments(form: JsonObject): readonly string[] {
  return [...collectArgumentForms(form)].flatMap(([name, forms]) =>
    canAnyHoldText(forms, form) ? [name] : [],
  );
}

// Goes over each part once, because a part can lead to others many times, and back to itself.
function canAnyHoldText(forms: readonly unknown[], root: JsonObject): boolean {
  const seen = new Set<unknown>();

  const queue = [...forms];

  for (const part of queue) {
    if (!isRecord(part)) {
      if (part !== false) {
        return true;
      }
    } else if (!seen.has(part)) {
      seen.add(part);

      const inner = collectInner(part, root);

      if (inner === 'text') {
        return true;
      }

      queue.push(...inner);
    }
  }

  return false;
}

type Part = Readonly<Record<string, unknown>>;

// The parts that hold text when this one does, or text for one that takes it itself.
function collectInner(part: Part, root: JsonObject): readonly unknown[] | 'text' {
  if (typeof part['$ref'] === 'string') {
    return [findFormPart(root, part['$ref'])];
  }

  if (Array.isArray(part['enum'])) {
    return part['enum'].some((value) => isNested(value)) ? 'text' : [];
  }

  if ('const' in part) {
    return isNested(part['const']) ? 'text' : [];
  }

  const types: readonly unknown[] = [part['type']].flat();

  if (types.every((type) => type === undefined)) {
    const branches = ['anyOf', 'oneOf', 'allOf'].flatMap((key) => toList(part[key]));

    return branches.length === 0 ? 'text' : branches;
  }

  if (types.includes('string')) {
    return 'text';
  }

  return [
    ...(types.includes('array') ? collectEntryForms(part) : []),
    ...(types.includes('object') ? collectFieldForms(part) : []),
  ];
}

// A list or an object that the form spells out. No rule can compare one.
function isNested(value: unknown): boolean {
  return typeof value === 'object' && value !== null;
}

function toList(value: unknown): readonly unknown[] {
  return Array.isArray(value) ? value : [];
}

function collectEntryForms(part: Part): readonly unknown[] {
  // An older form lists the forms of the first entries under items, and gives the rest their own.
  const rest = Array.isArray(part['items']) ? part['additionalItems'] : part['items'];

  return [...toList(part['prefixItems']), ...toList(part['items']), rest ?? true];
}

function collectFieldForms(part: Part): readonly unknown[] {
  const named = ['properties', 'patternProperties'].flatMap((key) =>
    isRecord(part[key]) ? Object.values(part[key]) : [],
  );

  // An object takes any other key too, unless its form says no.
  return [...named, part['additionalProperties'] ?? true];
}
