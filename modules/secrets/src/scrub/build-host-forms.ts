import { domainToASCII, domainToUnicode } from 'node:url';
import { toOneCase } from '../scan/to-one-case.ts';
import { buildValueForms } from './build-value-forms.ts';
import { toCaseInsensitiveForms } from './to-case-insensitive-forms.ts';
import type { ValueForm } from './types.ts';

// The forms to look for in a host name, which has no letter case. A pattern folds the case of ASCII
// letters alone, so a value with others is also looked for as a host name writes it.
export function buildHostForms(value: string, forms: readonly ValueForm[]): readonly ValueForm[] {
  const inHost = /\P{ASCII}/u.test(value) ? toHostLetters(value.trim()) : '';

  return toCaseInsensitiveForms([...forms, ...buildValueForms(inHost)]);
}

const LAST_LABEL = '.test';

// Empty for a value that no host name can hold. The label after it keeps a value that ends in a
// number from being read as an address.
function toHostLetters(value: string): string {
  // The host would end at one of these, and the start of the value alone would then count.
  if (/[\s/\\?#@:]/u.test(value)) {
    return '';
  }

  const host = domainToUnicode(domainToASCII(`${value}${LAST_LABEL}`));

  return toOneCase(host.slice(0, -LAST_LABEL.length));
}
