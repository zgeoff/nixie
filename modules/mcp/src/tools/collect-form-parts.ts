import { isRecord } from '@zgeoff/std';

type Part = Readonly<Record<string, unknown>>;

// The whole form and each branch of it, at any depth: every part that may name arguments.
export function collectFormParts(form: Part): readonly Part[] {
  const branches = ['anyOf', 'oneOf', 'allOf'].flatMap((key) => {
    const listed: unknown = form[key];

    return Array.isArray(listed) ? listed.filter((one) => isRecord(one)) : [];
  });

  return [form, ...branches.flatMap((branch) => collectFormParts(branch))];
}
