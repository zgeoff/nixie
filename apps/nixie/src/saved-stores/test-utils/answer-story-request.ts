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

  // the push services of the story's browsers
  ['/takes', () => Promise.resolve(new Response(null, { status: 201 }))],
  ['/ended', () => Promise.resolve(new Response(null, { status: 410 }))],
  ['/silent', () => Promise.reject(new Error('the line is down'))],
]);

// The sign-in service of the story's secrets and its push services, which stand in for the network. Each path says how the
// service answers there, whatever it is sent.
export function answerStoryRequest(url: string): Promise<Response> {
  const answer = ANSWERS.get(new URL(url).pathname);

  return answer === undefined
    ? Promise.reject(new Error(`the story's network has no answer for ${url}`))
    : answer();
}
