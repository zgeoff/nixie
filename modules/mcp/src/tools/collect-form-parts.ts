import { isRecord } from '@zgeoff/std';

type Part = Readonly<Record<string, unknown>>;

// The whole form, and each branch of it and part it refers to, at any depth: every part that may name
// arguments. The form's references end, because nixie can check it.
export function collectFormParts(form: Part): readonly Part[] {
  const parts = form['$defs'] ?? form['definitions'];
  const known = isRecord(parts) ? parts : {};

  return collectParts(form, known);
}

function collectParts(form: Part, known: Part): readonly Part[] {
  const ref = form['$ref'];
  const named = typeof ref === 'string' ? [known[ref.slice(ref.lastIndexOf('/') + 1)]] : [];

  const branches = ['anyOf', 'oneOf', 'allOf'].flatMap((key): readonly unknown[] => {
    const listed: unknown = form[key];

    return Array.isArray(listed) ? listed : [];
  });

  return [
    form,
    ...[...named, ...branches].flatMap((part) => (isRecord(part) ? collectParts(part, known) : [])),
  ];
}
