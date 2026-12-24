import { expect, test } from 'bun:test';
import { buildAuthorizeURL } from './build-authorize-url.ts';

test('it builds the address of the page with the challenge of the verifier, and never the verifier', () => {
  const address = buildAuthorizeURL({
    authorizeURL: 'https://accounts.test/auth?hl=en',
    clientID: 'nixie-garden',
    redirectURI: 'https://nixie.test/sign-in/return',
    state: 'state-1',

    // the pair that RFC 7636 gives as its example
    verifier: 'dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk',
    scopes: ['openid', 'beds.read'],
    params: { access_type: 'offline', state: 'state-of-the-feature' },
    resource: 'https://tools.test/mcp',
  });

  const url = new URL(address);

  expect({
    page: `${url.origin}${url.pathname}`,
    params: Object.fromEntries(url.searchParams),
  }).toStrictEqual({
    page: 'https://accounts.test/auth',
    params: {
      hl: 'en',
      access_type: 'offline',
      response_type: 'code',
      client_id: 'nixie-garden',
      redirect_uri: 'https://nixie.test/sign-in/return',
      state: 'state-1',
      code_challenge: 'E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM',
      code_challenge_method: 'S256',
      scope: 'openid beds.read',
      resource: 'https://tools.test/mcp',
    },
  });
});
