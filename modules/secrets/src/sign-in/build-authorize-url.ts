import type { BeginSignIn } from './types.ts';

interface AuthorizeParts extends Pick<BeginSignIn, 'params' | 'resource' | 'scopes'> {
  readonly authorizeURL: string;
  readonly clientID: string;
  readonly redirectURI: string;
  readonly state: string;
  readonly verifier: string;
}

// The address of the provider's own page, where you sign in. Whatever nixie itself sets wins over a
// parameter of the feature's.
export function buildAuthorizeURL(parts: AuthorizeParts): string {
  const url = new URL(parts.authorizeURL);

  const own = {
    response_type: 'code',
    client_id: parts.clientID,
    redirect_uri: parts.redirectURI,
    state: parts.state,
    code_challenge: buildChallenge(parts.verifier),
    code_challenge_method: 'S256',
    ...(parts.scopes.length === 0 ? {} : { scope: parts.scopes.join(' ') }),
    ...(parts.resource === undefined ? {} : { resource: parts.resource }),
  };

  for (const [name, value] of Object.entries({ ...parts.params, ...own })) {
    url.searchParams.set(name, value);
  }

  return url.href;
}

function buildChallenge(verifier: string): string {
  return new Bun.CryptoHasher('sha256').update(verifier).digest('base64url');
}
