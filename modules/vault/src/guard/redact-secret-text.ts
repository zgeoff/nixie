import { buildSecretPattern } from './build-secret-pattern';

const dots = '••••••••';

// Dots out each secret, in each form that a page can carry it, wherever it sits in the text
export function redactSecretText(text: string, secrets: readonly string[]): string {
  const pattern = buildSecretPattern(secrets);

  return pattern === null ? text : text.replace(pattern, dots);
}
