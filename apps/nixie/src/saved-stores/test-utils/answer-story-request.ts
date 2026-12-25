import { STORY_CODES, STORY_TOOL_TOKENS, answerStoryTools } from './answer-story-tools.ts';
import { STORY_MARK } from './constants.ts';

const ANSWERS: ReadonlyMap<string, (request: Request) => Promise<Response>> = new Map([
  [
    '/replaces',
    () =>
      Promise.resolve(
        Response.json({
          access_token: `${STORY_MARK}-orchard-access-thistle`,
          refresh_token: `${STORY_MARK}-orchard-refresh-2`,
        }),
      ),
  ],
  [
    '/keeps',
    () => Promise.resolve(Response.json({ access_token: `${STORY_MARK}-meadow-access-clover` })),
  ],
  ['/ends', () => Promise.resolve(Response.json({ error: 'invalid_grant' }, { status: 400 }))],
  ['/refuses', () => Promise.resolve(new Response('', { status: 400 }))],
  ['/agrees', () => Promise.resolve(new Response(''))],
  ['/silent', () => Promise.reject(new Error('the line is down'))],
  ['/mcp', answerStoryTools],
  [
    '/.well-known/oauth-protected-resource/mcp',
    (request) =>
      Promise.resolve(
        Response.json({
          resource: `${new URL(request.url).origin}/mcp`,
          authorization_servers: ['https://accounts.orchard.test'],
        }),
      ),
  ],
  [
    '/.well-known/oauth-authorization-server',
    () =>
      Promise.resolve(
        Response.json({
          issuer: 'https://accounts.orchard.test',
          authorization_endpoint: 'https://accounts.orchard.test/asks',
          token_endpoint: 'https://accounts.orchard.test/tokens',
          revocation_endpoint: 'https://accounts.orchard.test/agrees',
          code_challenge_methods_supported: ['S256'],
        }),
      ),
  ],
  ['/tokens', answerTokens],
]);

// The network of the story, such as the sign-in service of its secrets and its tool servers. Each path
// says how the other end answers there.
export function answerStoryRequest(request: Request): Promise<Response> {
  const answer = ANSWERS.get(new URL(request.url).pathname);

  return answer === undefined
    ? Promise.reject(new Error(`the story's network has no answer for ${request.url}`))
    : answer(request);
}

const NAMES = ['spring', 'autumn', 'meadow', 'wilted'] as const;

// Trades a code for its token, and renews each token but the meadow's for as long as nixie asks. It
// renews the meadow's once.
async function answerTokens(request: Request): Promise<Response> {
  const text = await request.text();

  const form = new URLSearchParams(text);

  const refresh = form.get('refresh_token');

  const name = NAMES.find((one) =>
    refresh === null
      ? form.get('code') === STORY_CODES[one]
      : refresh.startsWith(`${STORY_MARK}-${one}-tools-refresh`),
  );

  if (name === undefined || refresh === `${STORY_MARK}-meadow-tools-refresh-2`) {
    return Response.json({ error: 'invalid_grant' }, { status: 400 });
  }

  const isNextRefresh = refresh !== null && name === 'meadow';

  return Response.json({
    access_token: STORY_TOOL_TOKENS[name],
    refresh_token: `${STORY_MARK}-${name}-tools-refresh-${isNextRefresh ? '2' : '1'}`,
    token_type: 'Bearer',
    expires_in: 3600,
  });
}
