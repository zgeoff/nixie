import { files } from '@heynixie/files';
import { createOutsideStorage } from '@heynixie/files/test-utils';
import { timers } from '@heynixie/timers';
import type { VaultOptions } from '../create-vault.ts';
import type { PageView } from '../types.ts';

type EntryOptions = Pick<
  VaultOptions<PageView>,
  'browser' | 'failedPagesKept' | 'isWider' | 'ownerName' | 'pendingNoticeAfterMs' | 'takesCards'
>;

// What a vault needs beside its locks: options with a browser that shows no page, and the services
// that it uses. Build it again for each host, because a service runs in one.
export function buildVaultParts() {
  const options: EntryOptions = {
    browser: {
      readView: () => Promise.resolve(null),
      fillPage: () => Promise.reject(new Error('the browser shows no page')),
      readLanding: () => Promise.reject(new Error('the browser shows no page')),
      readPageCopy: () => Promise.reject(new Error('the browser shows no page')),
      clearSite: () => Promise.resolve(),
    },
    isWider: () => Promise.resolve(false),
    takesCards: true,
    ownerName: 'marlow',
    pendingNoticeAfterMs: 7 * 24 * 60 * 60_000,
    failedPagesKept: 50,
  };

  const fileService = files.create({
    storage: createOutsideStorage().storage,
    userID: 'user',
    threadType: 'threads.thread',
    scrubBytes: (bytes) => bytes,
    opensUploads: () => true,
    uploads: [],
  });

  return {
    options,
    services: [fileService, timers.create({ readZone: () => Promise.resolve('Etc/UTC') })] as const,
  };
}
