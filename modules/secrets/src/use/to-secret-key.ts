import type { SecretOwner } from './types.ts';

// The one name of a secret in everything the door keeps in memory. An ID alone is the model's own
// input, so two features must never meet under one.
export function toSecretKey(owner: SecretOwner, ref: string): string {
  return JSON.stringify([owner.feature, owner.type, ref]);
}
