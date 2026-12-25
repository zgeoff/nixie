import { use } from 'react';
import invariant from 'tiny-invariant';
import { SignOutContext } from './sign-out-context.ts';
import type { SignOut } from './sign-out-context.ts';

// For a page that fills the window, and so has the sign-out that the bar has on every other.
export function useSignOut(): SignOut {
  const signOut = use(SignOutContext);

  invariant(signOut !== null, 'the page has a session above it');

  return signOut;
}
