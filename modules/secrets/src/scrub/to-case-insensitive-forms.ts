import type { ValueForm } from './types.ts';

// The same forms, matched in any letter case, for a text that a transport lower-cases, such as a
// header name.
export function toCaseInsensitiveForms(forms: readonly ValueForm[]): readonly ValueForm[] {
  return forms.map((form) => ({ ...form, pattern: new RegExp(form.pattern.source, 'giu') }));
}
