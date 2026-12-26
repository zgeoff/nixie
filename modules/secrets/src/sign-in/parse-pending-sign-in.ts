import { pendingSignInSchema } from './pending-sign-in-schema.ts';
import type { PendingSignIn } from './types.ts';

// Throws for a sign-in that could send a token or a code anywhere but over https, that no return
// could be told apart for, or that would open a page of another site at its end.
export function parsePendingSignIn(value: unknown): PendingSignIn {
  return pendingSignInSchema.parse(value);
}
