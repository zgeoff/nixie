import type { JsonObject } from '@heynixie/kernel';
import { isRecord } from '@zgeoff/std';
import { findFormPart } from './find-form-part.ts';

type Part = Readonly<Record<string, unknown>>;

// The whole form, and each branch of it and part it refers to, at any depth: every part that may name
// arguments. The form's references end, because nixie can check it.
export function collectFormParts(form: JsonObject): readonly Part[] {
  return collectParts(form, form);
}

function collectParts(part: Part, form: JsonObject): readonly Part[] {
  const ref = part['$ref'];
  const named = typeof ref === 'string' ? [findFormPart(form, ref)] : [];

  const branches = ['anyOf', 'oneOf', 'allOf'].flatMap((key): readonly unknown[] => {
    const listed: unknown = part[key];

    return Array.isArray(listed) ? listed : [];
  });

  return [
    part,
    ...[...named, ...branches].flatMap((one) => (isRecord(one) ? collectParts(one, form) : [])),
  ];
}
