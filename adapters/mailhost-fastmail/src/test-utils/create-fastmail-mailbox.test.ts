import { expect, test } from 'bun:test';
import { createFastmailMailbox } from './create-fastmail-mailbox.ts';

test('it answers a request in memory, and names the places of the real service', async () => {
  const mailbox = createFastmailMailbox(() => 0);

  const reply = await mailbox.answerRequest(
    new Request('https://api.fastmail.com/jmap/session', {
      headers: { authorization: `Bearer ${mailbox.token}` },
    }),
  );

  const session: unknown = await reply.json();

  expect(session).toMatchObject({
    apiUrl: 'https://api.fastmail.com/jmap/api/',
    downloadUrl: expect.stringMatching(
      /^https:\/\/www\.fastmailusercontent\.com\/jmap\/download\//u,
    ),
  });
});
