import { STORY_TOOL_KEYS, answerStoryTools } from './answer-story-tools.ts';
import { STORY_MARK } from './constants.ts';

const TOKEN_AGAIN = `${STORY_MARK}-meadow-tools-refresh-1`;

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

  // the push services of the story's browsers
  ['/takes', () => Promise.resolve(new Response(null, { status: 201 }))],
  ['/ended', () => Promise.resolve(new Response(null, { status: 410 }))],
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
          token_endpoint: 'https://accounts.orchard.test/renews-once',
          revocation_endpoint: 'https://accounts.orchard.test/agrees',
          code_challenge_methods_supported: ['S256'],
        }),
      ),
  ],
  ['/renews-once', answerRenewal],
]);

// The network of the story, such as the sign-in service of its secrets, its tool servers and its push
// services. Each path says how the other end answers there.
export function answerStoryRequest(request: Request): Promise<Response> {
  const answer = ANSWERS.get(new URL(request.url).pathname);

  return answer === undefined
    ? Promise.reject(new Error(`the story's network has no answer for ${request.url}`))
    : answer(request);
}

// Trades a code for a token, renews that token once, and refuses to renew it again.
async function answerRenewal(request: Request): Promise<Response> {
  const text = await request.text();

  const refresh = new URLSearchParams(text).get('refresh_token');

  return refresh === null || refresh === TOKEN_AGAIN
    ? Response.json({
        access_token: STORY_TOOL_KEYS.meadow,
        refresh_token: refresh === null ? TOKEN_AGAIN : `${STORY_MARK}-meadow-tools-refresh-2`,
        token_type: 'Bearer',
        expires_in: 3600,
      })
    : Response.json({ error: 'invalid_grant' }, { status: 400 });
}
