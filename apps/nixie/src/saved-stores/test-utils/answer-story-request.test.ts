import { expect, test } from 'bun:test';
import { createFastmailMailbox } from '@heynixie/mailhost-fastmail/test-utils';
import { answerStoryRequest } from './answer-story-request.ts';
import { STORY_MARK } from './constants.ts';

test('it answers a path again after the answer before it was read', async () => {
  const first = await answerStoryRequest(
    new Request('https://accounts.orchard.test/keeps'),
    createFastmailMailbox(() => 0),
  );

  await first.text();

  const second = await answerStoryRequest(
    new Request('https://accounts.orchard.test/keeps'),
    createFastmailMailbox(() => 0),
  );

  const body: unknown = await second.json();

  expect([second.status, body]).toStrictEqual([
    200,
    { access_token: `${STORY_MARK}-meadow-access-clover` },
  ]);
});

test('it refuses a path that the story gives no answer for', async () => {
  await expect(
    answerStoryRequest(
      new Request('https://accounts.orchard.test/other'),
      createFastmailMailbox(() => 0),
    ),
  ).rejects.toThrow("the story's network has no answer for https://accounts.orchard.test/other");
});

test('it answers a request to the mail service from the mailbox, and gives up when the request does', async () => {
  const mailbox = createFastmailMailbox(() => 0);
  const headers = { authorization: `Bearer ${mailbox.token}` };
  const url = 'https://api.fastmail.com/jmap/session';

  const reply = await answerStoryRequest(new Request(url, { headers }), mailbox);

  expect(reply.status).toBe(200);

  const ended = new Request(url, { headers, signal: AbortSignal.abort() });

  await expect(answerStoryRequest(ended, mailbox)).rejects.toThrow();
});
