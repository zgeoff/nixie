import type { KeptSignIn } from './attach-use.ts';
import { keptSignInSchema } from './kept-sign-in-schema.ts';

// Throws as for a feature's own sign-in, and takes one that nixie made in the browser too.
export function parseKeptSignIn(value: unknown): KeptSignIn {
  return keptSignInSchema.parse(value);
}
