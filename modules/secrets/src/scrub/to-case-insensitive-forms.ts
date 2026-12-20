import { buildLiteralPattern } from './build-literal-pattern.ts';
import type { ValueForm } from './build-value-forms.ts';

// The same forms, matched in any letter case, for a text that a transport lower-cases, such as a
// header name.
export function toCaseInsensitiveForms(forms: readonly ValueForm[]): readonly RegExp[] {
  return forms
    .filter((form) => form !== '')
    .map((form) => {
      const pattern = toPattern(form);

      return new RegExp(pattern.source, `${pattern.flags.replace('i', '')}i`);
    });
}

function toPattern(form: ValueForm): RegExp {
  if (typeof form === 'string') {
    return buildLiteralPattern(form);
  }

  return form instanceof RegExp ? form : form.encoded;
}
