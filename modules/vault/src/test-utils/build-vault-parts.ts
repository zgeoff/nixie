import { files } from '@heynixie/files';
import { createOutsideStorage } from '@heynixie/files/test-utils';
import { timers } from '@heynixie/timers';
import type { VaultOptions } from '../create-vault.ts';

type EntryOptions = Pick<
  VaultOptions,
  | 'browser'
  | 'failedPagesKept'
  | 'isWider'
  | 'ownerName'
  | 'pendingNoticeAfterMs'
  | 'readGetsMail'
  | 'takesCards'
>;

interface VaultPartsOptions {
  // A browser that shows no page, by default.
  readonly browser?: VaultOptions['browser'];

  // What nixie cuts out of a file before it keeps it; nothing, by default.
  readonly scrubBytes?: (bytes: Uint8Array) => Uint8Array;
}

// What a vault needs beside its locks: the options of its entries, and the services that it uses.
// Build it again for each host, because a service runs in one.
export function buildVaultParts(given: VaultPartsOptions = {}) {
  const options: EntryOptions = {
    browser: given.browser ?? {
      viewType: 'shed.view',
      readView: () => Promise.resolve(null),
      fillPage: () => Promise.reject(new Error('the browser shows no page')),
      readLanding: () => Promise.reject(new Error('the browser shows no page')),
      readPageCopy: () => Promise.reject(new Error('the browser shows no page')),
      clearSite: () => Promise.resolve(),
    },
    isWider: () => Promise.resolve(false),
    readGetsMail: () => Promise.resolve(false),
    takesCards: true,
    ownerName: 'marlow',
    pendingNoticeAfterMs: 7 * 24 * 60 * 60_000,
    failedPagesKept: 50,
  };

  const outside = createOutsideStorage();

  const fileService = files.create({
    storage: outside.storage,
    userID: 'user',
    threadType: 'threads.thread',
    scrubBytes: given.scrubBytes ?? ((bytes) => bytes),
    opensUploads: () => true,
    uploads: [],
  });

  return {
    options,
    services: [fileService, timers.create({ readZone: () => Promise.resolve('Etc/UTC') })] as const,
  };
}
