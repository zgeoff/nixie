import { done, field } from '@heynixie/kernel';
import type { Operation, ReadTx } from '@heynixie/kernel';
import { z } from 'zod';
import { isSentBy } from '../arrivals/is-mail-match.ts';
import { senderFilter } from '../arrivals/mail-match.ts';
import { MAIL_SUBJECT_TYPE, READS_MAIL, THREAD_SUBJECT_TYPE } from '../constants.ts';
import { RECEIVED_STATES, SENT_STATES, readMailRows } from '../state/read-mail-rows.ts';
import { readMailRow, readMails } from '../state/read-mails.ts';
import type { OpenedMail } from '../state/read-mails.ts';
import { toMailID } from '../state/to-mail-id.ts';
import { toThreadID } from '../state/to-thread-id.ts';
import type { MailOptions, MailRow, MailScope } from '../types.ts';
import { escapeLinkTags } from './escape-link-tags.ts';
import { readHasMail } from './read-has-mail.ts';
import { describeMailRefusal, mailRefusal, refuseMail } from './refuse-mail.ts';
import type { MailRefusal } from './refuse-mail.ts';

const listInput = z.strictObject({
  mailID: field
    .id(MAIL_SUBJECT_TYPE)
    .exactOptional()
    .describe('One mail alone, by its ID. Leave it out to list the mailbox.'),
  box: z
    .enum(['received', 'sent'])
    .exactOptional()
    .describe('Leave it out. The Mailbox page alone lists sent mail with it.'),
  from: senderFilter
    .exactOptional()
    .describe(
      'One sender, as an address such as sam@example.org, or a domain such as @example.org. Leave it out for every sender.',
    ),
  text: z
    .string()
    .min(1)
    .max(200)
    .exactOptional()
    .describe('Words that the subject or the text holds, in any case, such as invoice.'),
  isUnread: z
    .literal(true)
    .exactOptional()
    .describe('true for only the mail that nobody read. Leave it out for all mail.'),
  limit: z
    .int()
    .min(1)
    .max(50)
    .exactOptional()
    .describe('The most mails to return, from 1 to 50. Leave it out for 20.'),
  before: field
    .id(MAIL_SUBJECT_TYPE)
    .exactOptional()
    .describe("The last page's next, to list older mail. Leave it out to start at the newest."),
});

type ListInput = z.output<typeof listInput>;

const listedMail = z.object({
  mailID: field.id(MAIL_SUBJECT_TYPE),
  threadID: field.id(THREAD_SUBJECT_TYPE),

  // Each is null for a mail whose record is damaged.
  from: field.outsideText().nullable(),
  to: z.array(field.outsideText()).exactOptional(),
  subject: field.outsideText().nullable(),
  atMs: field.time(),
  isUnread: z.boolean(),

  // On sent mail alone. unsure: nobody can tell whether it went.
  state: z.enum(['queued', 'sent', 'failed', 'unsure']).exactOptional(),
});

const listOutput = z.object({
  mails: z.array(listedMail),
  next: field.id(MAIL_SUBJECT_TYPE).nullable(),
});

export function buildListMail(
  options: Pick<MailOptions, 'isOwner' | 'scrubText'>,
): Operation<MailScope, ListInput, z.output<typeof listOutput>, MailRefusal> {
  return {
    description:
      'Lists the mail that arrived in your own mailbox, newest first, each with its ID, thread, sender, subject and time. Use it to find a mail, then open it with mail_read. To hear of mail as it comes, set a wait for mail.arrived with triggers_set. When next is not null, older mail is left.',
    input: listInput,
    output: listOutput,
    refusal: mailRefusal,
    describeRefusal: describeMailRefusal,
    isOffered: readHasMail,

    // The box is for the page alone, so it counts only from you, whoever else names it.
    check: (input, tx) => {
      const isRefused = input.box === 'sent' && !options.isOwner(tx.action.actor);

      return isRefused ? refuseMail('only-received') : undefined;
    },
    impact: () => READS_MAIL,
    describe: () => ({ sentence: 'List the mail in the mailbox', fields: [] }),
    apply: async (tx, input) => {
      if (input.mailID !== undefined) {
        const mail = await readOneMail(tx, input.mailID, options.isOwner(tx.action.actor));

        return mail === null
          ? refuseMail('unknown-mail')
          : done({ mails: [toListed(mail, options.scrubText)], next: null });
      }

      const before = input.before === undefined ? null : await readMailRow(tx, input.before);

      if (before === undefined) {
        return refuseMail('unknown-mail');
      }

      const page = await readPage(tx, input, before, options.scrubText);

      return done({
        mails: page.mails.map((mail) => toListed(mail, options.scrubText)),
        next: page.next === null ? null : toMailID(page.next),
      });
    },
  };
}

// A mail that went out is listed for you alone.
async function readOneMail(
  tx: ReadTx<MailScope>,
  mailID: string,
  isOwner: boolean,
): Promise<OpenedMail | null> {
  const row = await readMailRow(tx, mailID);

  if (row === undefined || (row.state !== 'received' && !isOwner)) {
    return null;
  }

  const [mail] = await readMails(tx, [row]);

  return mail ?? null;
}

type ScrubText = MailOptions['scrubText'];

function toListed(mail: OpenedMail, scrubText: ScrubText): z.output<typeof listedMail> {
  const row = mail.row;
  const words = mail.words;

  return {
    mailID: toMailID(row.mail_id),
    threadID: toThreadID(row.thread_id),
    from: words === null ? null : toShown(scrubText(words.from)),
    ...(row.state === 'received' || words === null
      ? {}
      : { to: words.to.map((address) => toShown(scrubText(address))) }),
    subject: words === null ? null : toShown(scrubText(words.subject)),
    atMs: row.at_ms,
    isUnread: row.is_unread === 1,
    ...(row.state === 'received' ? {} : { state: row.state }),
  };
}

const MOST_SHOWN_CHARS = 1000;

function toShown(text: string): string {
  return escapeLinkTags(text.slice(0, MOST_SHOWN_CHARS));
}

const DEFAULT_LIMIT = 20;

// The words are sealed, so the list opens the mails a batch at a time until its page is full.
const BATCH = 50;

async function readPage(
  tx: ReadTx<MailScope>,
  input: ListInput,
  start: MailRow | null,
  scrubText: ScrubText,
): Promise<{ readonly mails: readonly OpenedMail[]; readonly next: string | null }> {
  const limit = input.limit ?? DEFAULT_LIMIT;
  const mails: OpenedMail[] = [];
  let before = start;

  // One more than the page says whether any are left.
  while (mails.length <= limit) {
    const rows = await readMailRows(tx, {
      states: input.box === 'sent' ? SENT_STATES : RECEIVED_STATES,
      before,
      limit: BATCH,
      ...(input.isUnread === true ? { isUnread: true } : {}),
    });

    const opened = await readMails(tx, rows);

    mails.push(...opened.filter((mail) => isListed(input, mail, scrubText)));

    before = rows.at(-1) ?? null;

    if (rows.length < BATCH) {
      break;
    }
  }

  const shown = mails.slice(0, limit);

  return {
    mails: shown,
    next: mails.length > limit ? (shown.at(-1)?.row.mail_id ?? null) : null,
  };
}

function isListed(input: ListInput, mail: OpenedMail, scrubText: ScrubText): boolean {
  const words = mail.words;

  if (words === null) {
    return input.from === undefined && input.text === undefined;
  }

  const wanted = input.text?.toLowerCase();

  const hasText =
    wanted === undefined ||
    [words.subject, words.text, words.html].some((text) =>
      scrubText(text).toLowerCase().includes(wanted),
    );

  return hasText && (input.from === undefined || isSentBy(input.from, words.from));
}
