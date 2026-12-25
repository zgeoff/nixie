import type { JsonObject } from '@heynixie/kernel';
import { isRecord } from '@zgeoff/std';
import { collectFormParts } from './collect-form-parts.ts';

// The forms of each argument that a tool's form names, at its top and in each of its branches.
export function collectArgumentForms(form: JsonObject): ReadonlyMap<string, readonly unknown[]> {
  const found = new Map<string, readonly unknown[]>();

  for (const part of collectFormParts(form)) {
    const named = isRecord(part['properties']) ? Object.entries(part['properties']) : [];

    for (const [name, one] of named) {
      found.set(name, [...(found.get(name) ?? []), one]);
    }
  }

  return found;
}
