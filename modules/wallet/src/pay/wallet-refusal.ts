import { refuse } from '@heynixie/kernel';
import { z } from 'zod';

const KINDS = [
  'bad-amount',
  'card-changed',
  'no-card-field',
  'not-repeating',
  'not-unconfirmed',
  'page-changed',
  'posts-elsewhere',
  'total-changed',
  'total-mismatch',
  'unconfirmed-repeat',
  'unknown-purchase',
  'which-card',
] as const;

export const walletRefusal = z.object({ kind: z.enum(KINDS), message: z.string() });

export type WalletRefusal = z.infer<typeof walletRefusal>;

export interface Refused {
  readonly kind: 'refused';
  readonly refusal: WalletRefusal;
}

export function refuseWallet(kind: WalletRefusal['kind'], message: string): Refused {
  return refuse({ kind, message });
}
