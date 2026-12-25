import { encodeTestPicture } from '@heynixie/files/test-utils';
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
  [
    '/v1/images/generations',
    async () => {
      const picture = await encodeTestPicture({ width: 12, height: 8 }, 'png');

      return Response.json({ data: [{ b64_json: picture.toBase64() }] });
    },
  ],
  [
    '/v1/images/edits',
    () =>
      Promise.resolve(
        Response.json(
          {
            error: {
              code: 'moderation_blocked',
              message: `${STORY_MARK} no storms`,
              moderation_details: { moderation_stage: 'input' },
            },
          },
          { status: 400 },
        ),
      ),
  ],
  [
    '/v1beta/interactions',
    async () => {
      const picture = await encodeTestPicture({ width: 12, height: 8 }, 'jpeg');

      const content = [{ type: 'image', data: picture.toBase64() }];

      return Response.json({ steps: [{ type: 'model_output', content }] });
    },
  ],
  ['/ends', () => Promise.resolve(Response.json({ error: 'invalid_grant' }, { status: 400 }))],
  ['/refuses', () => Promise.resolve(new Response('', { status: 400 }))],
  ['/agrees', () => Promise.resolve(new Response(''))],

  // the push services of the story's browsers
  ['/takes', () => Promise.resolve(new Response(null, { status: 201 }))],
  ['/ended', () => Promise.resolve(new Response(null, { status: 410 }))],

  // the search provider and the pages that it finds. Only a search for leeks finds its key refused
  [
    '/api/v1/search',
    async (request) => {
      const sent = await request.text();

      if (sent.includes('leeks')) {
        return Response.json({ error: [] }, { status: 401 });
      }

      const found = {
        title: `${STORY_MARK} Marrows`,
        url: 'https://pages.orchard.test/marrows',
        snippet: `${STORY_MARK} They come up in June.`,
        time: '2026-02-01T00:00:00Z',
      };

      return Response.json({ data: { search: [found] } });
    },
  ],
  ['/marrows', () => Promise.resolve(buildTextPage(`${STORY_MARK} Sow each marrow in May.`, 200))],
  ['/peas', () => Promise.resolve(buildTextPage(`${STORY_MARK} Gone.`, 404))],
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

// The network of the story, such as the sign-in service of its secrets, its tool servers, its push
// services, its search provider and the pages that it finds, and the two providers of its pictures. Each path says how the other end answers there.
export function answerStoryRequest(request: Request): Promise<Response> {
  const answer = ANSWERS.get(new URL(request.url).pathname);

  return answer === undefined
    ? Promise.reject(new Error(`the story's network has no answer for ${request.url}`))
    : answer(request);
}

function buildTextPage(text: string, status: number): Response {
  return new Response(text, { status, headers: { 'content-type': 'text/plain' } });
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
