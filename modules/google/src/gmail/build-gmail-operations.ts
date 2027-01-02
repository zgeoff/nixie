import type { Files } from '@heynixie/files';
import type { CallAccount } from '../accounts/make-account-caller.ts';
import type { GoogleOptions } from '../types.ts';
import { buildMailDraft } from './changes/build-mail-draft.ts';
import { buildMailLabel } from './changes/build-mail-label.ts';
import { buildMailReply } from './changes/build-mail-reply.ts';
import { buildMailSendDraft } from './changes/build-mail-send-draft.ts';
import { buildMailSend } from './changes/build-mail-send.ts';
import type { SendDeps } from './changes/build-send-operation.ts';
import { buildMailReadAttachment } from './reads/build-mail-read-attachment.ts';
import { buildMailRead } from './reads/build-mail-read.ts';
import { buildMailSearch } from './reads/build-mail-search.ts';
import { makeReadWords } from './words/make-read-words.ts';
import type { HTMLReader } from './words/make-read-words.ts';

export interface GmailDeps {
  readonly options: GoogleOptions;
  readonly callAccount: CallAccount;
  readonly files: Files;
  readonly triggers: SendDeps['triggers'];

  // null while nixie has no sandbox to read HTML in.
  readonly html: HTMLReader | null;
}

export function buildGmailOperations(deps: GmailDeps) {
  const reads = { ...deps.options, ...deps };

  return {
    search: buildMailSearch(reads),
    read: buildMailRead({ ...reads, readWords: makeReadWords(deps.html) }),
    readAttachment: buildMailReadAttachment(reads),
    label: buildMailLabel(deps),
    draft: buildMailDraft(deps),
    send: buildMailSend(deps),
    reply: buildMailReply(deps),
    sendDraft: buildMailSendDraft(deps),
  };
}
