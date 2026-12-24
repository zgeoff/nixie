import type { PayloadOpened } from '@heynixie/kernel';
import { pendingSignInSchema } from './pending-sign-in-schema.ts';
import type { PendingSignIn } from './types.ts';

// What a sealed payload says of a sign-in, or null when nixie can't open or read it.
export function toPendingSignIn(opened: PayloadOpened | undefined): PendingSignIn | null {
  if (opened?.kind !== 'present') {
    return null;
  }

  return pendingSignInSchema.safeParse(opened.payload).data ?? null;
}
