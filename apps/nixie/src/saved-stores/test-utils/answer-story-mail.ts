import type { FastmailMailbox } from '@heynixie/mailhost-fastmail/test-utils';

const MAIL_HOST = /(?:^|\.)fastmail(?:usercontent)?\.com$/u;

// Answers for the mail service of the story, or null for a request to any other host.
export async function answerStoryMail(
  request: Request,
  mailbox: Pick<FastmailMailbox, 'answerRequest'>,
): Promise<Response | null> {
  if (!MAIL_HOST.test(new URL(request.url).hostname)) {
    return null;
  }

  const reply = await mailbox.answerRequest(request);

  // A mailbox that stays silent waits until nixie gives up.
  request.signal.throwIfAborted();

  return reply;
}
