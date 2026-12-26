import { files } from '@heynixie/files';
import { defineFeature, isUseAllowed } from '@heynixie/kernel';
import type { ReadTx } from '@heynixie/kernel';
import { parseAddress } from '@heynixie/place-form';
import { sandboxes } from '@heynixie/sandboxes';
import { secrets } from '@heynixie/secrets';
import { threads } from '@heynixie/threads';
import { buildPoll } from './arrivals/build-poll.ts';
import { formatMailMatch } from './arrivals/format-mail-match.ts';
import { isMailMatch } from './arrivals/is-mail-match.ts';
import type { MailMatch } from './arrivals/mail-match.ts';
import { MAIL_OFFERS, mailArrived } from './arrivals/mail-offers.ts';
import { readIsYours } from './arrivals/read-is-yours.ts';
import { MAILBOX_SUBJECT_TYPE, MAIL_SUBJECT_TYPE } from './constants.ts';
import { buildConnectMailbox } from './operations/build-connect-mailbox.ts';
import { buildDisconnectMailbox } from './operations/build-disconnect-mailbox.ts';
import { buildForgetMail } from './operations/build-forget-mail.ts';
import { buildListMail } from './operations/build-list-mail.ts';
import { buildReadMail } from './operations/build-read-mail.ts';
import { buildReadMailbox } from './operations/build-read-mailbox.ts';
import { buildReplyToMail } from './operations/build-reply-to-mail.ts';
import { buildSaveAttachment } from './operations/build-save-attachment.ts';
import { buildSendMail } from './operations/build-send-mail.ts';
import { MAIL_MIGRATIONS } from './schema/mail-migrations.ts';
import { mailboxesProjection } from './state/mailboxes-projection.ts';
import { mailsProjection } from './state/mails-projection.ts';
import { RECEIVED_STATES, readMailRows } from './state/read-mail-rows.ts';
import { readHasMailbox, readMailbox } from './state/read-mailbox.ts';
import { readMails } from './state/read-mails.ts';
import { readNewestInThread } from './state/read-newest-in-thread.ts';
import { toMailID } from './state/to-mail-id.ts';
import { toThreadID } from './state/to-thread-id.ts';
import type { AddressKeeper, MailOptions, MailRow, MailScope, MailTables } from './types.ts';

// The assistant's own mailbox. It takes in what arrives, sends each mail once, and wakes whoever waits
// for one.
export function createMail(options: MailOptions) {
  const reader = options.reader;

  const readers =
    reader === null
      ? null
      : sandboxes.disposable({
          name: 'html',
          image: reader.image,
          limits: reader.limits,
          network: 'none',
          slots: 1,
        });

  const kit = defineFeature<MailTables>()({
    name: 'mail',
    subjects: {
      mail: { shortIDPrefix: 'mai', forget: 'plain' },

      // It holds no words, and ends with its mails.
      thread: { shortIDPrefix: 'mth', forget: 'never' },

      // You disconnect a mailbox, which removes its token with it.
      mailbox: { shortIDPrefix: 'mbx', forget: 'never' },
    },
    migrations: MAIL_MIGRATIONS,
    uses: {
      messages: threads.messages.use({ arrived: mailArrived }),
      triggers: threads.triggers.offer<MailScope, typeof MAIL_OFFERS>({
        offers: MAIL_OFFERS,
        checkWait: (tx) => readWaitRefusal(tx),
        readMatchWords: (_tx, asked) => Promise.resolve(formatMailMatch(asked.match)),

        // Forgetting the newest mail of the thread ends the wait.
        readCopies: async (tx, asked) => {
          const threadID = asked.match.threadID;

          const newest =
            threadID === undefined ? undefined : await readNewestInThread(tx, threadID);

          return newest === undefined ? [] : [{ type: MAIL_SUBJECT_TYPE, id: newest.mail_id }];
        },
        readRecent: async (tx, asked) => {
          const mailbox = await readMailbox(tx);

          const isAllowed =
            mailbox !== null &&
            isUseAllowed(asked.onlyUses, { type: MAILBOX_SUBJECT_TYPE, id: mailbox.mailboxID });

          return isAllowed ? readRecent(tx, options, asked) : [];
        },
      }),
      files: files.use(),
      tokens: secrets.use({ type: 'token' }),
      ...(readers === null ? {} : { readers }),
    },
  });

  const tokens = kit.uses.tokens;
  const triggers = kit.uses.triggers;
  const html = reader === null || readers === null ? null : { reader, sandboxes: readers };
  const sending = { options, tokens, files: kit.uses.files, triggers };

  const feature = kit.feature({
    about: "send and read mail from nixie's own address.",
    operations: {
      'mail.list': kit.operation(buildListMail(options)),
      'mail.read': kit.operation(buildReadMail(options, html)),
      'mail.save-attachment': kit.operation(buildSaveAttachment(kit.uses.files)),
      'mail.send': kit.operation(buildSendMail(sending)),
      'mail.reply': kit.operation(buildReplyToMail(sending)),
      'mail.forget': kit.operation(buildForgetMail()),
      'mail.connect': kit.operation(buildConnectMailbox(options.host, tokens)),
      'mail.disconnect': kit.operation(buildDisconnectMailbox(tokens)),
      'mail.read-mailbox': kit.operation(buildReadMailbox(tokens)),
    },
    projections: [kit.projection(mailboxesProjection), kit.projection(mailsProjection)],
    workers: [
      kit.worker(buildPoll(options, { tokens, fire: triggers.fire, files: kit.uses.files })),
    ],
  });

  // The connected mailbox's own address, for the rules' list of the assistant's places.
  const isOwnAddress: AddressKeeper = kit.readPort(async (tx, place) => {
    const address = place.kind === 'address' ? parseAddress(place.id) : null;
    const mailbox = address === null ? null : await readMailbox(tx);

    return mailbox === null || parseAddress(mailbox.address) !== address
      ? null
      : { sinceSeq: mailbox.sinceSeq };
  });

  // Whether the mail of an account with that username arrives here. A name that is no address doesn't
  // say where its mail goes, and any connected mailbox does for it.
  const readGetsMail = kit.readPort(async (tx, username: string | null): Promise<boolean> => {
    const mailbox = await readMailbox(tx);

    const address = username === null ? null : parseAddress(username);

    return mailbox !== null && (address === null || parseAddress(mailbox.address) === address);
  });

  return { feature, isOwnAddress, readGetsMail };
}

// Why nobody can wait for mail, or null.
async function readWaitRefusal(tx: ReadTx<MailScope>): Promise<string | null> {
  const hasMailbox = await readHasMailbox(tx);

  return hasMailbox
    ? null
    : 'No mailbox is connected, so no mail arrives. The Mailbox page is where one is connected.';
}

// The mails that a new wait opens at a time, because each can hold a million characters.
const BATCH_ROWS = 50;
const MOST_SHOWN_CHARS = 1000;

interface RecentQuery {
  readonly match: MailMatch;
  readonly sinceMs: number;
  readonly limit: number;
}

// The mails that a wait set now has just missed, newest first.
async function readRecent(
  tx: ReadTx<MailScope>,
  options: Pick<MailOptions, 'isYours' | 'scrubText'>,
  query: RecentQuery,
) {
  const found = [];
  let before: MailRow | null = null;

  while (found.length < query.limit) {
    const rows: readonly MailRow[] = await readMailRows(tx, {
      states: RECEIVED_STATES,
      before,
      limit: BATCH_ROWS,
      sinceMs: query.sinceMs,
    });

    const mails = await readMails(tx, rows);

    for (const mail of mails) {
      if (mail.words === null) {
        continue;
      }

      const matched = {
        from: mail.words.from,
        subject: options.scrubText(mail.words.subject),
        threadID: mail.row.thread_id,
      };

      const isYours = await readIsYours(tx, matched.from, options);

      if (isMailMatch(query.match, matched, isYours)) {
        found.push({
          atMs: mail.row.at_ms,
          name: 'arrived' as const,
          value: {
            mailID: toMailID(mail.row.mail_id),
            threadID: toThreadID(matched.threadID),
            from: options.scrubText(matched.from).slice(0, MOST_SHOWN_CHARS),
            subject: matched.subject.slice(0, MOST_SHOWN_CHARS),
          },
          copies: [{ type: MAIL_SUBJECT_TYPE, id: mail.row.mail_id }],
        });
      }
    }

    if (rows.length < BATCH_ROWS) {
      break;
    }

    before = rows.at(-1) ?? null;
  }

  return found.slice(0, query.limit);
}
