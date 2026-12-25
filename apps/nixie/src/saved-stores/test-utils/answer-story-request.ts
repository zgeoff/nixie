import { encodeTestPicture } from '@heynixie/files/test-utils';
import { STORY_MARK } from './constants.ts';

type StoryAnswer = (sent: unknown) => Promise<Response>;

const ANSWERS: ReadonlyMap<string, StoryAnswer> = new Map<string, StoryAnswer>([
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

  // the push services of the story's browsers
  ['/takes', () => Promise.resolve(new Response(null, { status: 201 }))],
  ['/ended', () => Promise.resolve(new Response(null, { status: 410 }))],

  [
    '/v1/latest',
    () => Promise.resolve(Response.json({ base: 'USD', date: '2026-03-02', rates: { EUR: 0.8 } })),
  ],
  [
    '/api/v1/search',
    (sent) => {
      if (sent instanceof ArrayBuffer && new TextDecoder().decode(sent).includes('leeks')) {
        return Promise.resolve(Response.json({ error: [] }, { status: 401 }));
      }

      const found = {
        title: `${STORY_MARK} Marrows`,
        url: 'https://pages.orchard.test/marrows',
        snippet: `${STORY_MARK} They come up in June.`,
        time: '2026-02-01T00:00:00Z',
      };

      return Promise.resolve(Response.json({ data: { search: [found] } }));
    },
  ],
  ['/marrows', () => Promise.resolve(buildTextPage(`${STORY_MARK} Sow each marrow in May.`, 200))],
  ['/peas', () => Promise.resolve(buildTextPage(`${STORY_MARK} Gone.`, 404))],

  // Google signs you in, renews the sign-in once, then ends it. It hears of each one that nixie ends,
  // and answers each permission's cheapest read.
  ['/token', (sent) => Promise.resolve(answerGoogleToken(sent))],
  ['/revoke', () => Promise.resolve(Response.json({}))],
  ['/calendar/v3/calendars/primary/events', () => Promise.resolve(Response.json({}))],
  ['/calendar/v3/users/me/calendarList', () => Promise.resolve(Response.json({}))],
  ['/drive/v3/files', () => Promise.resolve(Response.json({}))],

  // A mailbox with one mail, which takes another.
  ['/gmail/v1/users/me/labels', () => Promise.resolve(Response.json({ labels: [] }))],
  ['/gmail/v1/users/me/profile', () => Promise.resolve(Response.json({ historyId: '100' }))],
  [
    '/gmail/v1/users/me/messages',
    () =>
      Promise.resolve(
        Response.json({ messages: [{ id: 'orchard-mail', threadId: 'orchard-thread' }] }),
      ),
  ],
  [
    '/gmail/v1/users/me/messages/orchard-mail',
    () =>
      Promise.resolve(
        Response.json({
          id: 'orchard-mail',
          threadId: 'orchard-thread',
          labelIds: ['INBOX'],
          snippet: `${STORY_MARK} Your marrows and peas are here.`,
          internalDate: '1772000000000',
          payload: {
            mimeType: 'text/plain',
            headers: [
              { name: 'From', value: `${STORY_MARK} <seeds@orchard.test>` },
              { name: 'To', value: `${STORY_MARK}@orchard.test` },
              { name: 'Subject', value: `${STORY_MARK} Your seeds` },
            ],
          },
        }),
      ),
  ],
  [
    '/gmail/v1/users/me/messages/send',
    () => Promise.resolve(Response.json({ id: 'orchard-sent', threadId: 'orchard-sent-thread' })),
  ],
  [
    '/gmail/v1/users/me/threads/orchard-sent-thread',
    () => Promise.resolve(Response.json({ messages: [] })),
  ],
  ['/silent', () => Promise.reject(new Error('the line is down'))],
]);

// The story's sign-in service, picture providers, provider of texts, push services, search provider, the
// pages it finds, Google and the site of the exchange rates, which stand in for the network. Each path
// says how it answers there, whatever it is sent, and only a search for leeks finds its key refused.
export function answerStoryRequest(url: string, sent?: unknown): Promise<Response> {
  const answer = ANSWERS.get(new URL(url).pathname);

  return answer === undefined
    ? Promise.reject(new Error(`the story's network has no answer for ${url}`))
    : answer(sent);
}

// The account's ID is AC and 32 of the digit.
function buildTextsPath(digit: string): string {
  return `/2010-04-01/Accounts/AC${digit.repeat(32)}/Messages.json`;
}

function buildTextPage(text: string, status: number): Response {
  return new Response(text, { status, headers: { 'content-type': 'text/plain' } });
}

function answerGoogleToken(sent: unknown): Response {
  const body = sent instanceof ArrayBuffer ? new TextDecoder().decode(sent) : String(sent);

  const form = new URLSearchParams(body);

  const refreshToken = form.get('refresh_token');

  if (refreshToken === `${STORY_MARK}-orchard-refresh-pippin`) {
    return Response.json({
      access_token: `${STORY_MARK}-orchard-access-russet`,
      refresh_token: `${STORY_MARK}-orchard-refresh-russet`,
      expires_in: 3600,
    });
  }

  if (refreshToken !== null) {
    return Response.json({ error: 'invalid_grant' }, { status: 400 });
  }

  const claims = {
    iss: 'https://accounts.google.com',
    aud: form.get('client_id'),
    exp: 9_000_000_000,
    sub: 'orchard-subject',
    email: `${STORY_MARK}@orchard.test`,
  };

  const idToken = [{ alg: 'RS256' }, claims, {}]
    .map((part) => btoa(JSON.stringify(part)))
    .join('.');

  return Response.json({
    access_token: `${STORY_MARK}-orchard-access-pippin`,
    refresh_token: `${STORY_MARK}-orchard-refresh-pippin`,
    expires_in: 3600,
    scope: [
      'openid',
      'email',
      'https://www.googleapis.com/auth/gmail.modify',
      'https://www.googleapis.com/auth/calendar.events',
      'https://www.googleapis.com/auth/calendar.calendarlist.readonly',
      'https://www.googleapis.com/auth/drive',
    ].join(' '),
    id_token: idToken,
  });
}
