import { expect, test } from 'bun:test';
import { createFastmailMailbox } from '@heynixie/mailhost-fastmail/test-utils';
import { answerStoryMail } from './answer-story-mail.ts';

test('it answers a request to the mail service from the mailbox', async () => {
  const mailbox = createFastmailMailbox(() => 0);

  const request = new Request('https://api.fastmail.com/jmap/session', {
    headers: { authorization: `Bearer ${mailbox.token}` },
  });

  const reply = await answerStoryMail(request, mailbox);

  expect(reply?.status).toBe(200);
});

test('it gives up when the request does', async () => {
  const mailbox = createFastmailMailbox(() => 0);

  const ended = new Request('https://api.fastmail.com/jmap/session', {
    headers: { authorization: `Bearer ${mailbox.token}` },
    signal: AbortSignal.abort(),
  });

  await expect(answerStoryMail(ended, mailbox)).rejects.toThrow();
});

test('it leaves a request to any other host', async () => {
  const mailbox = createFastmailMailbox(() => 0);

  const reply = await answerStoryMail(new Request('https://notfastmail.com/'), mailbox);

  expect(reply).toBeNull();
});
