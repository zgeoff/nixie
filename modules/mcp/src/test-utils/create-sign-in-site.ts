import { z } from 'zod';

const formSchema = z.object({
  to: z.string(),
  grant_type: z.string().optional(),
  resource: z.string().optional(),
  token: z.string().optional(),
});

type SignInForm = z.output<typeof formSchema>;

export interface SignInSiteOptions {
  // The server that a user signs in to here.
  readonly serverURL: string;

  // Where the site is, https://accounts.example when left out.
  readonly origin?: string;

  // The one token that it hands out each time, in place of a new one.
  readonly token?: string;

  // Changes what the server or the site says of itself. A null field is left out.
  readonly server?: Readonly<Record<string, unknown>>;
  readonly site?: Readonly<Record<string, unknown>>;
}

// A sign-in site in memory, with the description that the server gives of itself. Each token it hands
// out is token-1, token-2 and so on, and lasts an hour.
export function createSignInSite(options: SignInSiteOptions) {
  const buildToken = (count: number) => options.token ?? `token-${String(count)}-of-the-orchard`;
  const issuer = options.origin ?? 'https://accounts.example';
  const forms: SignInForm[] = [];
  const state = { tokens: 0, isEnded: false };

  return {
    issuer,

    // Each request for a token or for the end of a sign-in, in order.
    forms,

    // The token that it handed out last.
    readToken: () => buildToken(state.tokens),

    // Refuses each renewal from now on, as when the user took nixie's access away there.
    endSignIns: () => {
      state.isEnded = true;
    },

    // What it answers, or null for a path of the server's own.
    answerRequest: async (request: Request): Promise<Response | null> => {
      const path = new URL(request.url).pathname;

      if (path.startsWith('/.well-known/oauth-protected-resource')) {
        return Response.json(
          dropNulls({
            resource: options.serverURL,
            authorization_servers: [issuer],
            ...options.server,
          }),
        );
      }

      if (path === '/.well-known/oauth-authorization-server') {
        return Response.json(
          dropNulls({
            issuer,
            authorization_endpoint: `${issuer}/authorize`,
            token_endpoint: `${issuer}/token`,
            revocation_endpoint: `${issuer}/revoke`,
            code_challenge_methods_supported: ['S256'],
            ...options.site,
          }),
        );
      }

      if (path !== '/token' && path !== '/revoke') {
        return null;
      }

      const text = await request.text();

      const params = new URLSearchParams(text);

      const form = formSchema.parse({ to: path, ...Object.fromEntries(params) });

      forms.push(form);

      if (path === '/revoke') {
        return new Response('');
      }

      if (state.isEnded && form.grant_type === 'refresh_token') {
        return Response.json({ error: 'invalid_grant' }, { status: 400 });
      }

      state.isEnded = false;
      state.tokens += 1;

      return Response.json({
        access_token: buildToken(state.tokens),
        refresh_token: `renewal-${String(state.tokens)}-of-the-orchard`,
        token_type: 'Bearer',
        expires_in: 3600,
      });
    },
  };
}

function dropNulls(fields: Readonly<Record<string, unknown>>): Record<string, unknown> {
  return Object.fromEntries(Object.entries(fields).filter(([, value]) => value !== null));
}
