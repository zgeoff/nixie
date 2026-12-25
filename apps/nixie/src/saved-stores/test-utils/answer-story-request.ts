import { STORY_MARK } from './constants.ts';

const ANSWERS: ReadonlyMap<string, () => Promise<Response>> = new Map([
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
  [
    '/v1/latest',
    () => Promise.resolve(Response.json({ base: 'USD', date: '2026-03-02', rates: { EUR: 0.8 } })),
  ],
  ['/silent', () => Promise.reject(new Error('the line is down'))],
]);

// The sign-in service of the story's secrets and the site of the exchange rates, which stand in for the
// network. Each path says how its service answers there, whatever it is sent.
export function answerStoryRequest(url: string): Promise<Response> {
  const answer = ANSWERS.get(new URL(url).pathname);

  return answer === undefined
    ? Promise.reject(new Error(`the story's network has no answer for ${url}`))
    : answer();
}
