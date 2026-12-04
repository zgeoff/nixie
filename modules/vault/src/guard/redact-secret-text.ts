import { buildSecretForms } from './build-secret-forms';

const dots = '••••••••';

// Dots out each secret, in each form that a page can carry it, wherever it sits in the text. The
// longest form goes first, so a secret that holds another is dotted out whole.
export function redactSecretText(text: string, secrets: readonly string[]): string {
  return secrets
    .flatMap((secret) => buildSecretForms(secret))
    .toSorted((left, right) => right.length - left.length)
    .reduce((current, form) => current.replaceAll(form, dots), text);
}
