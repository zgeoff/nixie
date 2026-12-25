import { expect, test } from 'bun:test';
import { answerStoryRequest } from './answer-story-request.ts';
import { STORY_MARK } from './constants.ts';

test('it answers a path again after the answer before it was read', async () => {
  const first = await answerStoryRequest('https://accounts.orchard.test/keeps');

  await first.text();

  const second = await answerStoryRequest('https://accounts.orchard.test/keeps');
  const body: unknown = await second.json();

  expect([second.status, body]).toStrictEqual([
    200,
    { access_token: `${STORY_MARK}-meadow-access-clover` },
  ]);
});

test('it refuses a path that the story gives no answer for', async () => {
  await expect(answerStoryRequest('https://accounts.orchard.test/other')).rejects.toThrow(
    "the story's network has no answer for https://accounts.orchard.test/other",
  );
});

test.each([
  ['marrows', 200],
  ['leeks', 401],
])('it answers a search for %s with the status %i', async (query, status) => {
  const sent = new TextEncoder().encode(JSON.stringify({ query })).buffer;

  const answer = await answerStoryRequest('https://kagi.com/api/v1/search', sent);

  expect(answer.status).toBe(status);
});
