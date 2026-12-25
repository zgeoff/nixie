import type { JsonObject } from '@heynixie/kernel';
import { isRecord } from '@zgeoff/std';
import { findFormPart } from './find-form-part.ts';

type Part = Readonly<Record<string, unknown>>;

// The whole form, and each branch of it and part it refers to, at any depth: every part that may name
// arguments. Each comes once, however many ways lead to it.
export function collectFormParts(form: JsonObject): readonly Part[] {
  const parts = new Set<Part>();

  const queue: unknown[] = [form];

  for (const part of queue) {
    if (isRecord(part) && !parts.has(part)) {
      parts.add(part);
      queue.push(...collectBranches(part, form));
    }
  }

  return [...parts];
}

function collectBranches(part: Part, form: JsonObject): readonly unknown[] {
  const ref = part['$ref'];
  const named = typeof ref === 'string' ? [findFormPart(form, ref)] : [];

  const lists = ['anyOf', 'oneOf', 'allOf'].flatMap((key): readonly unknown[] => {
    const listed: unknown = part[key];

    return Array.isArray(listed) ? listed : [];
  });

  const maps = ['dependentSchemas', 'dependencies'].flatMap((key) =>
    isRecord(part[key]) ? Object.values(part[key]) : [],
  );

  return [...named, ...lists, part['then'], part['else'], ...maps];
}
