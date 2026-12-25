import { refuse } from '@heynixie/kernel';
import { z } from 'zod';

const KINDS = [
  'bad-rules',
  'cards-off',
  'default-group',
  'entry-changed',
  'group-exists',
  'group-holds-entries',
  'is-locked',
  'no-field',
  'no-lock',
  'not-locked',
  'page-changed',
  'posts-elsewhere',
  'site-known',
  'unknown-entry',
  'unknown-group',
  'wrong-kind',
  'wrong-site',
] as const;

export const vaultRefusal = z.object({ kind: z.enum(KINDS), message: z.string() });

export type VaultRefusal = z.infer<typeof vaultRefusal>;

export interface Refused {
  readonly kind: 'refused';
  readonly refusal: VaultRefusal;
}

export function refuseVault(kind: VaultRefusal['kind'], message: string): Refused {
  return refuse({ kind, message });
}
