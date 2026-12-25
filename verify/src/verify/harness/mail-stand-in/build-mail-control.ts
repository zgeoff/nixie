import { parseMail } from '@heynixie/mail-text';
import { buildRawMail } from '@heynixie/mail-text/test-utils';
import type { FastmailMailbox } from '@heynixie/mailhost-fastmail/test-utils';
import invariant from 'tiny-invariant';
import type { z } from 'zod';
import type { controlRoutes } from '../control-routes.ts';

type MailRoutes = Pick<typeof controlRoutes, 'deliverMail' | 'answerSends' | 'mailService'>;

interface MailControl {
  readonly deliverMail: (mail: z.output<MailRoutes['deliverMail']['input']>) => {
    messageID: string;
  };
  readonly answerSends: (
    answer: z.output<MailRoutes['answerSends']['input']>,
  ) => z.output<MailRoutes['answerSends']['output']>;
  readonly mailService: () => z.output<MailRoutes['mailService']['output']>;
}

// What a check does at the stand-in for the mail service: brings a mail, sets how it answers a send, and
// reads what nixie sent. mailbox is null where the real service answers.
export function buildMailControl(mailbox: FastmailMailbox | null): MailControl {
  const count = { delivered: 0 };

  const getMailbox = (): FastmailMailbox => {
    if (mailbox === null) {
      throw new Error('this target reaches the real mail service');
    }

    return mailbox;
  };

  const listSent = () => {
    const service = getMailbox();

    return service.mails
      .filter((mail) => mail.place === 'sent' || mail.place === 'drafts')
      .map((mail) => {
        const read = parseMail(new TextEncoder().encode(mail.raw));

        return {
          // every mail that nixie writes has one
          messageID: read.messageID ?? '',
          to: [...read.to],
          subject: read.subject,
          text: read.text,
          deliveries: service.submissions.filter((id) => id === mail.id).length,
        };
      });
  };

  return {
    deliverMail: (mail) => {
      count.delivered += 1;

      const messageID = `check-${String(count.delivered)}@mail.example`;
      const answered = mail.reply === true ? listSent().at(-1)?.messageID : undefined;

      invariant(mail.reply !== true || answered !== undefined, 'nixie has sent no mail to answer');

      const raw = buildRawMail({
        messageID,
        from: mail.from,
        subject: mail.subject,
        ...(mail.text === undefined ? {} : { text: mail.text }),
        ...(mail.html === undefined ? {} : { html: mail.html }),
        ...(answered === undefined ? {} : { inReplyTo: answered }),
      });

      getMailbox().deliver(new TextDecoder().decode(raw));

      return { messageID };
    },
    answerSends: (answer) => {
      getMailbox().behaviour.sends = answer.as;

      return answer;
    },
    mailService: () => {
      const service = getMailbox();

      return { address: service.address, token: service.token, sent: listSent() };
    },
  };
}
