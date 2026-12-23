import type { SignIn } from './attach-use.ts';
import { signInSchema } from './sign-in-schema.ts';

// Throws for a sign-in that would renew anywhere but over https at the sites it names.
export function parseSignIn(value: unknown): SignIn {
  return signInSchema.parse(value);
}
