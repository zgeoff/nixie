import { buildValueForms } from './build-value-forms.ts';
import { toCaseInsensitiveForms } from './to-case-insensitive-forms.ts';
import type { ValueForm } from './types.ts';

// The forms to look for in a host name, which has no letter case. A pattern folds the case of ASCII
// letters alone, so a value with others is also looked for as a host name writes it.
export function buildHostForms(value: string, forms: readonly ValueForm[]): readonly ValueForm[] {
  const inHost = value.normalize('NFKC').toLowerCase();
  const isPlain = inHost === value.replaceAll(/[A-Z]/gu, (letter) => letter.toLowerCase());
  const written = isPlain ? [] : buildValueForms(inHost);

  return toCaseInsensitiveForms([...forms, ...written]);
}
