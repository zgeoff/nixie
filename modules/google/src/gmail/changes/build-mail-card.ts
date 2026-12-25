import { FILE_SUBJECT_TYPE } from '@heynixie/files';
import type { Description, DescriptionField } from '@heynixie/kernel';
import { formatLength } from '../../words/format-length.ts';
import type { DraftFacts } from '../mail/draft-facts.ts';
import type { MailFacts } from '../mail/mail-facts.ts';
import { collectPeople } from './collect-people.ts';
import type { Outgoing } from './outgoing.ts';

export interface AnsweredMail extends Pick<MailFacts, 'atMs' | 'from' | 'subject'> {
  // The user's time zone, whose day the card shows.
  readonly zone: string;
}

export interface CardParts {
  readonly verb: 'answer' | 'draft' | 'send';
  readonly approveLabel: string;

  // What a card may change. A draft goes as it is.
  readonly edits: readonly ('subject' | 'text')[];

  // The files of a draft, which are not nixie's own.
  readonly draftFiles: DraftFacts['files'];

  // The mail that it answers, or null for one that answers none.
  readonly answered?: AnsweredMail | null;

  // How long an answer wakes the assistant, null for never, or undefined for a card with no such line.
  readonly replyWake?: { readonly lengthMs: number | null; readonly isDefault: boolean };
}

const VERBS = { answer: 'Reply to', draft: 'Write a draft to', send: 'Send a mail to' } as const;

const TEXT_ALONE = {
  answer: 'nixie sends your text alone',
  draft: 'the draft holds your text alone',
  send: 'nixie sends your text alone',
} as const;

// The card of a mail, which shows everyone it reaches and every word of it.
export function buildMailCard(mail: Outgoing, parts: CardParts): Description {
  const [first = 'nobody', ...others] = collectPeople(mail);
  const more = others.length === 0 ? '' : ` and ${String(others.length)} more`;
  const answered = parts.answered ?? null;
  const about = answered === null || answered.subject === '' ? '' : ` about ${answered.subject}`;

  const canEdit = new Set(parts.edits);

  return {
    sentence: `${VERBS[parts.verb]} ${first}${more}${about}`,
    fields: [
      ...(answered === null ? [] : [{ label: 'In reply to', value: renderAnswered(answered) }]),
      { label: 'From', value: mail.from },
      ...buildPeople('To', mail.to),
      ...buildPeople('Cc', mail.cc),
      ...buildPeople('Bcc', mail.bcc),
      {
        label: 'Subject',
        value: mail.subject,
        ...(canEdit.has('subject') ? { edit: { kind: 'text', path: ['subject'] } as const } : {}),
      },
      {
        label: 'Text',
        value: mail.text,

        // New words leave the old ones in the HTML, so it goes.
        ...(canEdit.has('text')
          ? { edit: { kind: 'text', path: ['text'], clears: [['html']] } as const }
          : {}),
      },
      ...(mail.html === null ? [] : [{ label: 'As HTML', html: mail.html }]),
      ...(mail.html === null || !canEdit.has('text')
        ? []
        : [
            {
              label: 'If you change the text',
              value: `The HTML version of this mail is dropped, and ${TEXT_ALONE[parts.verb]}.`,
            },
          ]),
      ...mail.files.map((id) => ({ label: 'File', file: { type: FILE_SUBJECT_TYPE, id } })),
      ...parts.draftFiles.map((file) => ({
        label: 'File',
        value: `${file.name} (${file.type}, ${String(file.bytes)} bytes)`,
      })),
      ...(parts.replyWake === undefined ? [] : [buildWakeLine(parts.replyWake)]),
    ],
    approveLabel: parts.approveLabel,

    // An answer to an older drawing of a draft counts for nothing.
    ...(mail.draft === null ? {} : { basis: mail.draft.digest }),
  };
}

function renderAnswered(answered: AnsweredMail): string {
  const day = new Date(answered.atMs).toLocaleDateString('en-GB', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    timeZone: answered.zone,
  });

  return `${answered.from}, ${day}, "${answered.subject}"`;
}

function buildPeople(label: string, addresses: readonly string[]): readonly DescriptionField[] {
  return addresses.length === 0 ? [] : [{ label, value: addresses.join(', ') }];
}

function buildWakeLine(wake: NonNullable<CardParts['replyWake']>): DescriptionField {
  const length = wake.lengthMs === null ? 'never' : `for ${formatLength(wake.lengthMs)}`;

  return {
    label: 'An answer wakes the assistant',
    value: wake.isDefault ? `${length}, the default` : length,
  };
}
