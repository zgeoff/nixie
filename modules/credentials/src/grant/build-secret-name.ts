import { createHash } from 'node:crypto';
import { modelSecretNameLength, modelSecretPrefix } from './constants';

export function buildSecretName(parts: readonly string[]): string {
  const digest = createHash('sha256').update(parts.join('\n')).digest('hex');

  return `${modelSecretPrefix}${digest.slice(0, modelSecretNameLength - modelSecretPrefix.length)}`;
}
