import { sessionCookieName } from '@heynixie/contract';

interface PresentedToken {
  readonly token: string;
  readonly source: 'cookie' | 'bearer';
}

const BEARER_PREFIX = 'Bearer ';

// The session token a request carries: a bearer token when the Authorization header has one, else
// the session cookie.
export function pickSessionToken(headers: Headers): PresentedToken | null {
  const authorization = headers.get('authorization') ?? '';

  if (authorization.startsWith(BEARER_PREFIX)) {
    const token = authorization.slice(BEARER_PREFIX.length).trim();

    return token === '' ? null : { token, source: 'bearer' };
  }

  const cookie = (headers.get('cookie') ?? '')
    .split(';')
    .map((part) => part.trim())
    .find((part) => part.startsWith(`${sessionCookieName}=`));

  const token = cookie?.slice(sessionCookieName.length + 1) ?? '';

  return token === '' ? null : { token, source: 'cookie' };
}
