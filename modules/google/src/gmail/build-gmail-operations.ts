import type { Files } from '@heynixie/files';
import type { CallAccount } from '../accounts/make-account-caller.ts';
import type { GoogleOptions } from '../types.ts';
import { buildMailReadAttachment } from './reads/build-mail-read-attachment.ts';
import { buildMailRead } from './reads/build-mail-read.ts';
import { buildMailSearch } from './reads/build-mail-search.ts';
import { makeReadWords } from './words/make-read-words.ts';
import type { HTMLReader } from './words/make-read-words.ts';

export interface GmailDeps {
  readonly options: GoogleOptions;
  readonly callAccount: CallAccount;
  readonly files: Files;

  // null while nixie has no sandbox to read HTML in.
  readonly html: HTMLReader | null;
}

export function buildGmailOperations(deps: GmailDeps) {
  return {
    search: buildMailSearch(deps),
    read: buildMailRead({ ...deps, readWords: makeReadWords(deps.html) }),
    readAttachment: buildMailReadAttachment(deps),
  };
}
