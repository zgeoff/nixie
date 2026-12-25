import { expect, test } from 'bun:test';
import { buildRawMail } from '@heynixie/mail-text/test-utils';
import { createFastmailMailbox } from '@heynixie/mailhost-fastmail/test-utils';
import { buildMailControl } from './build-mail-control.ts';

test('it brings a mail that answers the newest sent one, and tells how often each went', () => {
  const mailbox = createFastmailMailbox(() => 0);
  const control = buildMailControl(mailbox);

  const raw = buildRawMail({
    messageID: 'first@mail.example',
    to: 'sam@example.org',
    subject: 'Saturday',
    text: 'Does 10 suit you?',
  });

  const sent = mailbox.deliver(new TextDecoder().decode(raw), { place: 'sent' });

  mailbox.submissions.push(sent.id);

  control.deliverMail({
    from: 'sam@example.org',
    subject: 'Re: Saturday',
    text: 'Yes',
    reply: true,
  });

  expect({
    sent: control.mailService().sent,
    answers: mailbox.mails.at(-1)?.raw.includes('In-Reply-To: <first@mail.example>'),
  }).toStrictEqual({
    sent: [
      {
        messageID: 'first@mail.example',
        to: ['sam@example.org'],
        subject: 'Saturday',
        text: 'Does 10 suit you?',
        deliveries: 1,
      },
    ],
    answers: true,
  });
});

test('it refuses where the real mail service answers', () => {
  const control = buildMailControl(null);

  expect(() => control.answerSends({ as: 'taken' })).toThrow('reaches the real mail service');
});
