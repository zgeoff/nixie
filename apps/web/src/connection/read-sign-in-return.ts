export interface SignInReturn {
  readonly state: string;
  readonly code: string;
}

// What the return route left in the fragment of the page's address: the state and the code of a
// sign-in that waits for a tap. A fragment never goes to a server, so neither value reaches a log.
export function readSignInReturn(fragment: string): SignInReturn | null {
  const query = fragment.startsWith('#') ? fragment.slice(1) : fragment;

  const params = new URLSearchParams(query);

  const state = params.get('state');
  const code = params.get('code');

  return state === null || state === '' || code === null || code === '' ? null : { state, code };
}
