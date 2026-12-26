import type { Files } from '@heynixie/files';
import type { ReadTx } from '@heynixie/kernel';
import type { AccountRefusal } from '../../accounts/account-refusal.ts';
import { readAccountChoice } from '../../accounts/read-account-choice.ts';
import type { AccountAsk } from '../../accounts/read-account-choice.ts';
import { toReachedAddress } from '../../addresses/to-reached-address.ts';
import { readSeen } from '../../items/read-seen.ts';
import type { GoogleScope } from '../../types.ts';
import { MOST_FILE_BYTES } from '../constants.ts';
import type { GmailRefusal } from '../gmail-refusal.ts';
import { draftFacts } from '../mail/draft-facts.ts';
import { mailFacts } from '../mail/mail-facts.ts';
import type { Outgoing } from './outgoing.ts';
import { pickReplyPeople } from './pick-reply-people.ts';

export type OutgoingRead =
  | { readonly kind: 'ready'; readonly mail: Outgoing }
  | { readonly kind: 'refused'; readonly refusal: GmailRefusal };

interface Words {
  readonly text: string;
  readonly html?: string | null;
  readonly files?: readonly string[];
}

export type OutgoingAsk =
  | {
      readonly kind: 'new';
      readonly accountID: string | undefined;
      readonly to: readonly string[];
      readonly cc: readonly string[];
      readonly bcc: readonly string[];
      readonly subject: string;
      readonly words: Words;
    }
  | {
      readonly kind: 'answer';
      readonly messageID: string;
      readonly isReplyAll: boolean;
      readonly words: Words;
    }
  | { readonly kind: 'draft'; readonly draftID: string };

// The mail that a call asks for, from its input and from the saved copies of what it names, or why it
// can't go. Its people here are the ones that the rules judge, the card shows and the mail names.
export async function readOutgoing(
  tx: ReadTx<GoogleScope>,
  ask: OutgoingAsk,
  use: Pick<AccountAsk, 'isChange' | 'onlyUses'>,
): Promise<OutgoingRead> {
  const itemIDs = ask.kind === 'new' ? [] : [ask.kind === 'answer' ? ask.messageID : ask.draftID];

  const choice = await readAccountChoice(tx, {
    accountID: ask.kind === 'new' ? ask.accountID : undefined,
    itemIDs,
    permission: 'gmail',
    ...use,
  });

  if (choice.kind === 'refused') {
    return refuseWith(choice.refusal);
  }

  const from = toReachedAddress(choice.account.address);

  if (from === null) {
    return refuseWith({ kind: 'bad-address' });
  }

  const base = { accountID: choice.account.accountID, from };

  if (ask.kind === 'new') {
    return { kind: 'ready', mail: buildNewMail(ask, base) };
  }

  return ask.kind === 'answer' ? readAnswer(tx, ask, base) : readDraft(tx, ask.draftID, base);
}

function refuseWith(
  refusal: AccountRefusal | GmailRefusal,
): Extract<OutgoingRead, { kind: 'refused' }> {
  return { kind: 'refused', refusal };
}

const MOST_SUBJECT_CHARS = 989;

type Base = Pick<Outgoing, 'accountID' | 'from'>;

async function readAnswer(
  tx: ReadTx<GoogleScope>,
  ask: Extract<OutgoingAsk, { kind: 'answer' }>,
  base: Base,
): Promise<OutgoingRead> {
  const item = await readSeen(tx, ask.messageID);

  if (item?.type !== 'google.message') {
    return refuseWith({ kind: 'unknown-item' });
  }

  const facts = mailFacts.parse(item.facts);
  const people = pickReplyPeople(facts, base.from, ask.isReplyAll);

  if (people.kind !== 'people') {
    return refuseWith({ kind: people.kind });
  }

  const subject = /^re:/iu.test(facts.subject) ? facts.subject : `Re: ${facts.subject}`;

  return {
    kind: 'ready',
    mail: {
      ...base,
      to: [...people.to],
      cc: [...people.cc],
      bcc: [],
      subject: subject.slice(0, MOST_SUBJECT_CHARS),
      ...toWords(ask.words),
      threadGoogleID: facts.threadGoogleID,
      answered: { itemID: ask.messageID, googleID: item.googleID, isReplyAll: ask.isReplyAll },
      draft: null,
    },
  };
}

function toWords(words: Words): Pick<Outgoing, 'files' | 'html' | 'text'> {
  const html = words.html === undefined || words.html === '' ? null : words.html;

  return { text: words.text, html, files: [...(words.files ?? [])] };
}

async function readDraft(
  tx: ReadTx<GoogleScope>,
  draftID: string,
  base: Base,
): Promise<OutgoingRead> {
  const item = await readSeen(tx, draftID);

  if (item?.type !== 'google.draft') {
    return refuseWith({ kind: 'unknown-item' });
  }

  const facts = draftFacts.parse(item.facts);
  const people = toDraftPeople(facts);

  if (people === null) {
    return refuseWith({ kind: 'bad-address' });
  }

  if (people.to.length + people.cc.length + people.bcc.length === 0) {
    return refuseWith({ kind: 'nobody-left' });
  }

  if (facts.isCut) {
    return refuseWith({ kind: 'draft-too-long' });
  }

  return {
    kind: 'ready',
    mail: {
      ...base,
      ...people,
      subject: facts.subject,
      text: facts.text,
      html: facts.html === '' ? null : facts.html,
      files: [],
      threadGoogleID: facts.threadGoogleID,
      answered: null,
      draft: { itemID: draftID, googleID: item.googleID, digest: item.version },
    },
  };
}

// A mail in a thread of its own, from what the call says.
export function buildNewMail(ask: Extract<OutgoingAsk, { kind: 'new' }>, base: Base): Outgoing {
  return {
    ...base,
    to: [...ask.to],
    cc: [...ask.cc],
    bcc: [...ask.bcc],
    subject: ask.subject,
    ...toWords(ask.words),
    threadGoogleID: null,
    answered: null,
    draft: null,
  };
}

type DraftPeople = Pick<Outgoing, 'bcc' | 'cc' | 'to'>;

// The people of a draft, each address in its one form, or null when nixie can write no mail to one.
export function toDraftPeople(facts: DraftPeople): DraftPeople | null {
  const to = facts.to.map((address) => toReachedAddress(address));
  const cc = facts.cc.map((address) => toReachedAddress(address));
  const bcc = facts.bcc.map((address) => toReachedAddress(address));

  return isWritable(to) && isWritable(cc) && isWritable(bcc)
    ? { to: [...to], cc: [...cc], bcc: [...bcc] }
    : null;
}

function isWritable(addresses: readonly (string | null)[]): addresses is readonly string[] {
  return addresses.every((address) => address !== null);
}

// Why the files can't go with a mail, or null.
export async function readFilesRefusal(
  tx: Parameters<Files['readInfo']>[0],
  files: Pick<Files, 'readInfo'>,
  fileIDs: readonly string[],
): Promise<GmailRefusal | null> {
  let bytes = 0;

  for (const fileID of fileIDs) {
    const file = await files.readInfo(tx, fileID);

    if (file === null || 'kind' in file) {
      return { kind: 'no-file' };
    }

    bytes += file.bytes;
  }

  return bytes > MOST_FILE_BYTES ? { kind: 'too-many-bytes' } : null;
}
