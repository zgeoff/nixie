import { expect, test } from 'bun:test';
import { answerStoryRequest } from './answer-story-request.ts';
import { STORY_MARK } from './constants.ts';

test('it answers a path again after the answer before it was read', async () => {
  const first = await answerStoryRequest(new Request('https://accounts.orchard.test/keeps'));

  await first.text();

  const second = await answerStoryRequest(new Request('https://accounts.orchard.test/keeps'));
  const body: unknown = await second.json();

  expect([second.status, body]).toStrictEqual([
    200,
    { access_token: `${STORY_MARK}-meadow-access-clover` },
  ]);
});

test('it refuses a path that the story gives no answer for', async () => {
  const asked = answerStoryRequest(new Request('https://accounts.orchard.test/other'));

  await expect(asked).rejects.toThrow(
    "the story's network has no answer for https://accounts.orchard.test/other",
  );
});

test.each([
  ['marrows', 200],
  ['leeks', 401],
])('it answers a search for %s with the status %i', async (query, status) => {
  const answer = await answerStoryRequest(
    new Request('https://kagi.com/api/v1/search', {
      method: 'POST',
      body: JSON.stringify({ query }),
    }),
  );

  expect(answer.status).toBe(status);
});
