import { encodeTestPicture } from '@heynixie/files/test-utils';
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
  ['/silent', () => Promise.reject(new Error('the line is down'))],
]);

// The sign-in service of the story's secrets and the two providers of its pictures, which stand in for
// the network. Each path says how a service answers there, whatever it is sent.
export function answerStoryRequest(url: string): Promise<Response> {
  const answer = ANSWERS.get(new URL(url).pathname);

  return answer === undefined
    ? Promise.reject(new Error(`the story's network has no answer for ${url}`))
    : answer();
}
