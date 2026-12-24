import type { SignInReturn } from './types.ts';

// Null for a fragment that names no sign-in.
export function parseSignInReturn(fragment: string): SignInReturn | null {
  const params = new URLSearchParams(fragment.replace(/^#/u, ''));

  const state = params.get('state') ?? '';

  return state === ''
    ? null
    : {
        state,
        code: params.get('code'),
        error: params.get('error'),
        issuer: params.get('iss'),
      };
}
