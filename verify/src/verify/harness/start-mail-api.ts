import { parseMail } from '@heynixie/mail-text';
import { buildRawMail } from '@heynixie/mail-text/test-utils';
import { startStandInFastmail } from '@heynixie/mailhost-fastmail/test-utils';
import invariant from 'tiny-invariant';
import type { z } from 'zod';
import type { controlRoutes } from './control-routes.ts';

type MailRoutes = Pick<typeof controlRoutes, 'deliverMail' | 'answerSends' | 'mailService'>;

export interface MailAPI {
  // Each origin of the mail service, with the address that stands in for it on this machine.
  readonly standIns: Readonly<Record<string, string>>;

  // Brings a mail to the mailbox, and returns the Message-ID that it chose for it.
  readonly deliver: (mail: z.output<MailRoutes['deliverMail']['input']>) => string;

  // How the service answers each send from now on.
  readonly update: (answer: z.output<MailRoutes['answerSends']['input']>['as']) => void;
  readonly read: () => z.input<MailRoutes['mailService']['output']>;

  // Empties the mailbox, and takes each send again.
  readonly reset: () => void;
  readonly stop: () => Promise<void>;
}

const API = 'https://api.fastmail.com';
const DOWNLOADS = 'https://www.fastmailusercontent.com';

// A stand-in for the mail service, with one invented mailbox, so a check sends no real mail. It names
// the service's own origins, so nixie's rules judge those.
export function startMailAPI(nowMs: () => number): MailAPI {
  const mailbox = startStandInFastmail({ nowMs });
  const count = { delivered: 0 };

  mailbox.behaviour.names.api = API;
  mailbox.behaviour.names.download = DOWNLOADS;

  const listSent = () =>
    mailbox.mails
      .filter((mail) => mail.place === 'sent' || mail.place === 'drafts')
      .map((mail) => {
        const read = parseMail(new TextEncoder().encode(mail.raw));

        invariant(read.messageID !== null, 'nixie sent a mail with no Message-ID');

        return {
          messageID: read.messageID,
          to: [...read.to],
          subject: read.subject,
          text: read.text,
          deliveries: mailbox.submissions.filter((id) => id === mail.id).length,
        };
      });

  return {
    standIns: { [API]: mailbox.origin, [DOWNLOADS]: mailbox.origin },
    deliver: (mail) => {
      const answered = mail.reply === true ? listSent().at(-1) : undefined;

      if (mail.reply === true && answered === undefined) {
        throw new Error('nixie has sent no mail to answer');
      }

      count.delivered += 1;

      const messageID = `check-${String(count.delivered)}@mail.example`;

      const raw = buildRawMail({
        messageID,
        from: mail.from,
        subject: mail.subject,
        ...(mail.text === undefined ? {} : { text: mail.text }),
        ...(mail.html === undefined ? {} : { html: mail.html }),
        ...(mail.attachment === undefined ? {} : { attachments: [mail.attachment] }),
        ...(answered === undefined ? {} : { inReplyTo: answered.messageID }),
      });

      mailbox.deliver(new TextDecoder().decode(raw));

      return messageID;
    },
    update: (answer) => {
      mailbox.behaviour.sends = answer;
    },
    read: () => ({ address: mailbox.address, token: mailbox.token, sent: listSent() }),
    reset: () => {
      mailbox.mails.splice(0);
      mailbox.submissions.splice(0);

      mailbox.behaviour.sends = 'taken';
    },
    stop: mailbox.stop,
  };
}
