import type { SignInState } from './types.ts';

export interface SignInAPI {
  readonly url: string;

  // What the provider says of the sign-in from now on.
  readonly update: (state: SignInState) => void;
  readonly stop: () => Promise<void>;
}

const CODE = 'FERN-1234';

// A stand-in for the service that signs a ChatGPT plan in with a code. It holds one invented
// account, and nobody types the code: a check says when it was typed, and when the sign-in ends.
export function startSignInAPI(): SignInAPI {
  const current: { state: SignInState } = { state: 'waiting' };

  const answerToken = async (request: Request): Promise<Response> => {
    const asked = await request.text();

    if (current.state !== 'approved') {
      return Response.json({ error: 'invalid_grant' }, { status: 400 });
    }

    return Response.json({
      id_token: buildIDToken(),
      refresh_token: 'a-stand-in-refresh-token',

      // The sign-in's own trade gives no token for a request.
      ...(asked.includes('authorization_code')
        ? {}
        : { access_token: `a-stand-in-token-${crypto.randomUUID()}`, expires_in: 60 }),
    });
  };

  const server = Bun.serve({
    hostname: '127.0.0.1',
    port: 0,
    routes: {
      '/api/accounts/deviceauth/usercode': () =>
        Response.json({ device_auth_id: 'a-stand-in-sign-in', user_code: CODE, interval: 1 }),
      '/api/accounts/deviceauth/token': () =>
        current.state === 'approved'
          ? Response.json({ authorization_code: 'a-stand-in-code', code_verifier: 'a-verifier' })
          : new Response(null, { status: 403 }),
      '/oauth/token': answerToken,
    },

    // It runs no model, so a request to the plan's own address ends here and never at the provider.
    fetch: () => new Response(null, { status: 404 }),
  });

  return {
    url: server.url.href,
    update: (state) => {
      current.state = state;
    },
    stop: () => server.stop(true),
  };
}

function buildIDToken(): string {
  const claims = {
    email: 'fern@example.com',
    'https://api.openai.com/auth': { chatgpt_plan_type: 'plus' },
  };

  return `e30.${Buffer.from(JSON.stringify(claims)).toString('base64url')}.e30`;
}
