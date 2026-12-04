import { buildSecretForms } from './build-secret-forms';

const dots = '••••••••';

// Dots out each secret, in each form that a page can carry it, wherever it sits in the text. The
// longest form goes first, so a secret that holds another is dotted out whole. A URL can escape
// only some characters, so each secret also matches with each one as it is or percent-encoded.
export function redactSecretText(text: string, secrets: readonly string[]): string {
  const forms = secrets
    .flatMap((secret) => buildSecretForms(secret))
    .toSorted((left, right) => right.length - left.length)
    .reduce((current, form) => current.replaceAll(form, dots), text);

  return secrets
    .filter((secret) => secret !== '')
    .toSorted((left, right) => right.length - left.length)
    .reduce((current, secret) => current.replace(buildMixedPattern(secret), dots), forms);
}

function buildMixedPattern(secret: string): RegExp {
  const parts = [...secret].map((character) => {
    const escapes = [...new TextEncoder().encode(character)].map(
      (byte) => `%${byte.toString(16).padStart(2, '0')}`,
    );

    const upper = escapes.join('').toUpperCase();
    const lower = escapes.join('');

    return `(?:${escapeRegex(character)}|${upper}|${lower})`;
  });

  return new RegExp(parts.join(''), 'gu');
}

function escapeRegex(text: string): string {
  return text.replaceAll(/[.*+?^${}()|[\]\\]/gu, String.raw`\$&`);
}
