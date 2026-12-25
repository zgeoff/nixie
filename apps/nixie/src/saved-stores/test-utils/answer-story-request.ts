import type { FastmailMailbox } from '@heynixie/mailhost-fastmail/test-utils';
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
  ['/silent', () => Promise.reject(new Error('the line is down'))],
]);

// The network of the story: its mailbox, and the sign-in service of its secrets, where each path says how
// the service answers, whatever it is sent.
export async function answerStoryRequest(
  request: Request,
  mailbox: FastmailMailbox,
): Promise<Response> {
  const url = new URL(request.url);

  if (/(?:^|\.)fastmail(?:usercontent)?\.com$/u.test(url.hostname)) {
    const reply = await mailbox.answerRequest(request);

    // A mailbox that stays silent waits until nixie gives up.
    request.signal.throwIfAborted();

    return reply;
  }

  const answer = ANSWERS.get(url.pathname);

  return answer === undefined
    ? Promise.reject(new Error(`the story's network has no answer for ${request.url}`))
    : answer();
}
