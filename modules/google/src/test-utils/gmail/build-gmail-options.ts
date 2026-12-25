import { parseLinkMarks } from '@heynixie/page-text';
import { DAY_MS } from '../../constants.ts';
import type { GoogleOptions } from '../../types.ts';
import { buildMarkedPage } from './build-marked-page.ts';

export interface GmailState {
  // Whether the sandboxed reader works.
  readsHTML: boolean;

  // Whether whoever acts is in a conversation, whose links have IDs.
  isInConversation: boolean;
}

type GmailOptions = Pick<
  GoogleOptions,
  'gmailPollIntervalMs' | 'reader' | 'replyExpiryMs' | 'tagLinks' | 'wakeWindowMs'
>;

// What the Gmail tools of a test host are given, with a stand-in for the HTML reader and for the web's
// links, each of which shows as its number and its target.
export function buildGmailOptions(state: GmailState): GmailOptions {
  return {
    reader: {
      image: 'reader:1',
      limits: { vcpus: 1, memoryMiB: 64, diskMiB: 64 },
      readText: (_guest, page, maxTextBytes) =>
        state.readsHTML
          ? Promise.resolve(buildMarkedPage(page.bytes, maxTextBytes))
          : Promise.reject(new Error('the reader ended with no answer')),
    },
    tagLinks: (_wired, _action, read) => {
      const parts = parseLinkMarks(read.text).map((part) => renderPart(part, read.links));
      const text = parts.join('');
      const tagged = state.isInConversation ? text : null;

      return Promise.resolve(tagged);
    },
    gmailPollIntervalMs: 2 * 60_000,
    replyExpiryMs: 7 * DAY_MS,
    wakeWindowMs: 10 * 60_000,
  };
}

type TextPart = ReturnType<typeof parseLinkMarks>[number];

function renderPart(part: TextPart, links: readonly string[]): string {
  return typeof part === 'string'
    ? part
    : `[L${String(part.link + 1)} · ${links[part.link] ?? ''}]`;
}
