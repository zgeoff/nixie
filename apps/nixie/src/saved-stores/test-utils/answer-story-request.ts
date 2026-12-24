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

  // The provider of texts, for three accounts: one that takes each text and holds two that arrived, one
  // that refuses, and one whose line is down. Its one path sends a text and lists them, so the reply
  // answers both.
  [
    buildTextsPath('1'),
    () =>
      Promise.resolve(
        Response.json({
          sid: 'SM-sent',
          next_page_uri: null,
          messages: ['The gate code is 5521.', 'The seeds came.'].map((body) => ({
            sid: `SM-${body}`,
            from: '+15550100001',
            body: `${STORY_MARK} ${body}`,
            direction: 'inbound',
            date_sent: 'Mon, 02 Mar 2026 09:00:30 +0000',
            date_created: 'Mon, 02 Mar 2026 09:00:30 +0000',
          })),
        }),
      ),
  ],
  [
    buildTextsPath('2'),
    () =>
      Promise.resolve(Response.json({ message: `${STORY_MARK} No such number.` }, { status: 400 })),
  ],
  [buildTextsPath('3'), () => Promise.reject(new Error('the line is down'))],
  ['/silent', () => Promise.reject(new Error('the line is down'))],
]);

// The sign-in service of the story's secrets, which stands in for the network. Each path says how the
// service answers there, whatever it is sent.
export function answerStoryRequest(url: string): Promise<Response> {
  const answer = ANSWERS.get(new URL(url).pathname);

  return answer === undefined
    ? Promise.reject(new Error(`the story's network has no answer for ${url}`))
    : answer();
}

// The account's ID is AC and 32 of the digit.
function buildTextsPath(digit: string): string {
  return `/2010-04-01/Accounts/AC${digit.repeat(32)}/Messages.json`;
}
