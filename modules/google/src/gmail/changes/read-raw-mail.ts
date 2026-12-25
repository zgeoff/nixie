import type { Files } from '@heynixie/files';
import { SendRefusedError } from '@heynixie/kernel';
import type { AttemptContext } from '@heynixie/kernel';
import { buildOutgoingMail, isMessageIDText } from '@heynixie/mail-text';
import { getSentAddress } from '../../addresses/get-sent-address.ts';
import { readSeen } from '../../items/read-seen.ts';
import { toChangeError } from '../../sends/to-change-error.ts';
import type { GoogleScope } from '../../types.ts';
import type { Gmail } from '../../wire/gmail/create-gmail.ts';
import { GoogleAnswerError } from '../../wire/google-answer-error.ts';
import { SignInEndedError } from '../../wire/sign-in-ended-error.ts';
import { buildDraftDigest } from '../mail/build-draft-digest.ts';
import { buildDraftFacts } from '../mail/build-draft-facts.ts';
import { buildMailFacts } from '../mail/build-mail-facts.ts';
import { buildDraftRaw } from './build-draft-raw.ts';
import { collectPeople } from './collect-people.ts';
import type { Outgoing } from './outgoing.ts';
import { pickReplyPeople } from './pick-reply-people.ts';
import { toDraftPeople } from './read-outgoing.ts';

export interface MailToWrite extends Outgoing {
  // The Message-ID that nixie made, without angle brackets.
  readonly headerID: string;
  readonly writtenAtMs: number;
}

interface RawParts {
  readonly gmail: Gmail;
  readonly files: Pick<Files, 'readBytes'>;
  readonly context: AttemptContext<GoogleScope>;
  readonly ownerName: string;
}

// The raw message as it goes out, with what it answers or the draft that it is read again at Google. It
// throws a refusal when either is no longer what the card showed, and for any read that failed, because
// nothing went by then.
export async function readRawMail(parts: RawParts, mail: MailToWrite): Promise<Uint8Array> {
  try {
    return await (mail.draft === null ? readNewMail(parts, mail) : readDraftMail(parts, mail));
  } catch (error) {
    throw error instanceof SignInEndedError
      ? toChangeError(error, mail.accountID, parts.ownerName)
      : toRefusal(error, parts.context.signal);
  }
}

async function readNewMail(parts: RawParts, mail: MailToWrite): Promise<Uint8Array> {
  const references = await readReferences(parts, mail);

  const files: { name: string; mediaType: string; bytes: Uint8Array }[] = [];

  for (const fileID of mail.files) {
    const read = await parts.files.readBytes(parts.context, fileID);

    if (read.kind !== 'read') {
      throw new SendRefusedError('One of its files is gone.', { changed: 'nothing' });
    }

    files.push({ name: read.file.name, mediaType: read.file.mediaType, bytes: read.bytes });
  }

  const raw = buildOutgoingMail({
    messageID: mail.headerID,
    from: getSentAddress(mail.from),
    to: mail.to.map((address) => getSentAddress(address)),
    cc: mail.cc.map((address) => getSentAddress(address)),
    bcc: mail.bcc.map((address) => getSentAddress(address)),
    subject: mail.subject,
    text: mail.text,
    ...(mail.html === null ? {} : { html: mail.html }),
    references,
    files,
    sentAtMs: mail.writtenAtMs,
  });

  if (raw === null) {
    throw new SendRefusedError('An address in it can go in no mail.', { changed: 'nothing' });
  }

  return raw;
}

const MOST_REFERENCES = 50;

// What an answer names as the mails before it, the nearest first.
async function readReferences(parts: RawParts, mail: MailToWrite): Promise<readonly string[]> {
  const answered = mail.answered;

  if (answered === null) {
    return [];
  }

  const saved = await parts.context.read((tx) => readSeen(tx, answered.itemID));

  if (saved === null) {
    throw new SendRefusedError('The mail that it answers was forgotten.', { changed: 'nothing' });
  }

  const message = await parts.gmail.readMessage(answered.googleID, 'metadata');

  const facts = buildMailFacts(message);
  const live = pickReplyPeople(facts, mail.from, answered.isReplyAll);

  if (
    live.kind !== 'people' ||
    !isSame(
      collectPeople({ ...live, to: [...live.to], cc: [...live.cc], bcc: [] }),
      collectPeople(mail),
    )
  ) {
    throw new SendRefusedError(
      'The people of the mail that it answers are no longer the ones that were checked. Read the mail again, then answer it.',
      { changed: 'nothing' },
    );
  }

  return [...(facts.headerID === null ? [] : [facts.headerID]), ...facts.references]
    .filter((id) => isMessageIDText(id))
    .slice(0, MOST_REFERENCES);
}

function isSame(left: readonly string[], right: readonly string[]): boolean {
  return left.toSorted().join('\n') === right.toSorted().join('\n');
}

const DRAFT_CHANGED =
  'The draft changed in Gmail since it was last read, so nothing was sent. Read it again with gmail_read, then send it.';

async function readDraftMail(parts: RawParts, mail: MailToWrite): Promise<Uint8Array> {
  const saved = mail.draft;

  if (saved === null) {
    throw new SendRefusedError(DRAFT_CHANGED, { changed: 'nothing' });
  }

  const draft = await parts.gmail.readDraft(saved.googleID);
  const digest = await parts.context.read((tx) => Promise.resolve(buildDraftDigest(tx, draft.raw)));

  const people = toDraftPeople(buildDraftFacts(draft));

  if (
    digest !== saved.digest ||
    people === null ||
    !isSame(collectPeople(people), collectPeople(mail))
  ) {
    throw new SendRefusedError(DRAFT_CHANGED, { changed: 'nothing' });
  }

  return buildDraftRaw(draft.raw, {
    messageID: mail.headerID,
    to: people.to.map((address) => getSentAddress(address)),
    cc: people.cc.map((address) => getSentAddress(address)),
    bcc: people.bcc.map((address) => getSentAddress(address)),
  });
}

function toRefusal(error: unknown, signal: AbortSignal): SendRefusedError {
  if (signal.aborted) {
    return new SendRefusedError('No answer came from Google, so nothing was sent.', {
      changed: 'nothing',
    });
  }

  if (error instanceof SendRefusedError) {
    return error;
  }

  if (error instanceof GoogleAnswerError && error.isMissing) {
    return new SendRefusedError('Gmail no longer has the mail or the draft that it needs.', {
      changed: 'nothing',
    });
  }

  return new SendRefusedError(
    "nixie couldn't read what it needs from Gmail, so nothing was sent.",
    {
      changed: 'nothing',
      canClear: !(error instanceof GoogleAnswerError),
    },
  );
}
