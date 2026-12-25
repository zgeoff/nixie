import { SECRETS_PATH } from '../constants.ts';
import type { NixieSetting } from '../types.ts';
import { buildSecretFileName } from './build-secret-file-name.ts';

// The text of nixie's config.yaml, with one key on each line. Each value is JSON, which YAML reads as
// the same value, so a text that looks like a number stays a text.
export function buildConfigText(
  settings: Readonly<Record<string, NixieSetting>>,
  secretFileKeys: readonly string[],
): string {
  const paths = secretFileKeys.map(
    (key) => [key, `${SECRETS_PATH}/${buildSecretFileName(key)}`] as const,
  );

  return [...Object.entries(settings), ...paths]
    .map(([key, value]) => `${JSON.stringify(key)}: ${JSON.stringify(value)}\n`)
    .join('');
}
