import { expect, test } from 'bun:test';
import { answerStoryRequest } from './answer-story-request.ts';

test('it answers each path the same way every time', async () => {
  const first = await answerStoryRequest('https://accounts.orchard.test/ends');
  const second = await answerStoryRequest('https://accounts.orchard.test/ends');

  expect([first.status, second.status]).toStrictEqual([400, 400]);
});

test('it refuses a path that the story gives no answer for', async () => {
  await expect(answerStoryRequest('https://accounts.orchard.test/other')).rejects.toThrow(
    "the story's network has no answer for https://accounts.orchard.test/other",
  );
});
