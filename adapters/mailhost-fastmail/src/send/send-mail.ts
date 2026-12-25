import { SendRefusedError } from '@heynixie/kernel';
import { toSettledResult } from '@zgeoff/std';
import { JMAPError } from '../jmap/jmap-error.ts';
import { JMAP_SCHEMAS } from '../jmap/jmap-schemas.ts';
import { readMailboxIDs } from '../jmap/read-mailbox-ids.ts';
import { StatusError } from '../jmap/status-error.ts';
import { toErrorType } from '../jmap/to-error-type.ts';
import type { JMAPAccount, OutgoingMail } from '../types.ts';
import { readByMessageID } from './read-by-message-id.ts';
import { readIsSubmitted } from './read-is-submitted.ts';

interface SendQuery {
  readonly open: () => Promise<JMAPAccount>;
  readonly address: string;
}

// Puts the mail in the drafts, and asks Fastmail to deliver it, which files it as sent. A repeat takes up
// the draft that an earlier try left, and never asks twice.
export async function sendMail(
  query: SendQuery,
  mail: OutgoingMail,
): Promise<{ readonly hostID: string }> {
  const ready = await prepareMail(query, mail);

  if (ready.kind === 'ready') {
    await writeSubmission(ready);
  }

  return { hostID: ready.emailID };
}

interface Submission {
  readonly account: JMAPAccount;
  readonly emailID: string;
  readonly identityID: string;
  readonly draftsID: string;
  readonly sentID: string;
}

type Prepared =
  | { readonly kind: 'gone'; readonly emailID: string }
  | ({ readonly kind: 'ready' } & Submission);

// Nothing here delivers the mail, so every failure means that nothing went.
async function prepareMail(query: SendQuery, mail: OutgoingMail): Promise<Prepared> {
  try {
    const account = await query.open();
    const identityID = await readIdentityID(account, query.address);
    const [draftsID = '', sentID = ''] = await readMailboxIDs(account, ['drafts', 'sent']);

    const sent = mail.isRepeat ? await readByMessageID(account, sentID, mail.messageID) : null;

    if (sent !== null) {
      return { kind: 'gone', emailID: sent };
    }

    const left = mail.isRepeat ? await readByMessageID(account, draftsID, mail.messageID) : null;
    const draft = left === null ? await writeDraft(account, mail.raw, draftsID) : toOld(left);

    const isGone = await readIsGone(account, draft, sentID);

    return isGone
      ? { kind: 'gone', emailID: draft.emailID }
      : { kind: 'ready', account, emailID: draft.emailID, identityID, draftsID, sentID };
  } catch (error) {
    if (error instanceof SendRefusedError) {
      throw error;
    }

    const reason = error instanceof Error ? error.message : 'Fastmail gave no answer';
    const retryAfterMs = error instanceof StatusError ? error.retryAfterMs : null;

    throw new SendRefusedError(reason, {
      changed: 'nothing',
      canClear: true,
      ...(retryAfterMs === null ? {} : { retryAfterMs }),
    });
  }
}

async function readIdentityID(account: JMAPAccount, address: string): Promise<string> {
  const identities = await account.call('Identity/get', { ids: null }, JMAP_SCHEMAS.identities);

  const own = identities.list.find((identity) => identity.email.toLowerCase() === address);

  if (own === undefined) {
    throw new JMAPError('the Fastmail account has no identity for the assistant address');
  }

  return own.id;
}

interface Draft {
  readonly emailID: string;

  // Fastmail held it before this try.
  readonly isOld: boolean;
}

async function writeDraft(account: JMAPAccount, raw: Uint8Array, draftsID: string): Promise<Draft> {
  const blobID = await account.writeBlob(raw);

  const imported = await account.call(
    'Email/import',
    {
      emails: {
        draft: { blobId: blobID, mailboxIds: { [draftsID]: true }, keywords: { $draft: true } },
      },
    },
    JMAP_SCHEMAS.created,
  );

  const emailID = imported.created?.['draft']?.id;

  if (emailID !== undefined) {
    return { emailID, isOld: false };
  }

  const refusal = imported.notCreated?.['draft'];

  if (refusal?.type === 'alreadyExists' && typeof refusal.existingId === 'string') {
    return toOld(refusal.existingId);
  }

  throw new JMAPError(`Fastmail did not take the mail: ${toErrorType(refusal?.type)}`);
}

function toOld(emailID: string): Draft {
  return { emailID, isOld: true };
}

async function readIsGone(account: JMAPAccount, draft: Draft, sentID: string): Promise<boolean> {
  if (!draft.isOld) {
    return false;
  }

  const places = await account.call(
    'Email/get',
    { ids: [draft.emailID], properties: ['mailboxIds'] },
    JMAP_SCHEMAS.emailPlaces,
  );

  if (places.list[0]?.mailboxIds[sentID] === true) {
    return true;
  }

  const isSubmitted = await readIsSubmitted(account, draft.emailID);

  return isSubmitted;
}

// The one call after which the mail may have gone. Fastmail files the mail as it takes it, and one that it
// took and didn't file counts as sent.
async function writeSubmission(ready: Submission): Promise<void> {
  const submitted = await callSubmission(ready);

  const refusal = submitted.notCreated?.['submission'];

  if (submitted.created?.['submission'] !== undefined) {
    return;
  }

  if (refusal === undefined) {
    throw new Error('Fastmail did not say whether it sent the mail');
  }

  throw new JMAPError(`Fastmail did not send the mail: ${toErrorType(refusal.type)}`);
}

async function callSubmission(ready: Submission) {
  const called = await toSettledResult(
    ready.account.call(
      'EmailSubmission/set',
      {
        create: { submission: { identityId: ready.identityID, emailId: ready.emailID } },
        onSuccessUpdateEmail: {
          '#submission': {
            [`mailboxIds/${ready.draftsID}`]: null,
            [`mailboxIds/${ready.sentID}`]: true,
            'keywords/$draft': null,
          },
        },
      },
      JMAP_SCHEMAS.created,
    ),
  );

  if (called.status === 'fulfilled') {
    return called.value;
  }

  const failure = called.reason;

  // A server in front of Fastmail's can answer 503 after it passed the call on.
  throw failure instanceof JMAPError && failure.type === 'status-503'
    ? new Error(failure.message)
    : failure;
}
