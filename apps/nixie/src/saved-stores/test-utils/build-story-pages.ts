import { formatLinkMark } from '@heynixie/page-text';
import type { NixiePages } from '../../start/types.ts';
import type { NixieRuntime } from '../../types.ts';

// Reads each page as its plain text with one link to the page of the peas, in place of the program that
// reads HTML.
export function buildStoryPages(runtime: NixieRuntime): NixiePages {
  return {
    runtime,
    reader: {
      image: 'orchard-reader',
      limits: { vcpus: 1, memoryMiB: 64, diskMiB: 64 },
      readText: (_guest, page) =>
        Promise.resolve({
          text: `${new TextDecoder().decode(page.bytes)} ${formatLinkMark(0)}`,
          links: ['https://pages.orchard.test/peas'],
          isCut: false,
        }),
    },
  };
}
