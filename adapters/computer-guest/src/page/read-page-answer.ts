import type { Page, Response } from 'playwright-core';
import { z } from 'zod';
import { canBeBotChallenge, findBotChallenge } from './find-bot-challenge.ts';

export interface PageAnswer {
  // The HTTP status of the page's load, or null when it says nothing about the page now shown.
  readonly status: number | null;

  // why a site's bot protection answered in place of the page
  readonly blocked: string | null;
}

const heldSchema = z.object({ address: z.string(), markup: z.string() });
const MARKUP_LIMIT_BYTES = 256 * 1024;

// What a site answered the last page load of a tab with. A status that a bot challenge may have
// counts only while the tab still shows the document that it brought, because a challenge can send
// the tab on. Any other stays, because a page may rewrite its own address.
export async function readPageAnswer(page: Page, response: Response | null): Promise<PageAnswer> {
  const status = response?.status() ?? null;

  if (response === null || status === null || !canBeBotChallenge(status)) {
    return { status, blocked: null };
  }

  const held: unknown = await page.evaluate(buildMarkupScript(MARKUP_LIMIT_BYTES));

  const parsed = heldSchema.parse(held);
  const [address] = response.url().split('#');

  return parsed.address === address
    ? { status, blocked: findBotChallenge(status, response.headers(), parsed.markup) }
    : { status: null, blocked: null };
}

// Serializing the whole document first would hold all of a huge error page in memory, so the script
// walks the nodes and stops at the limit. It reads the address before the walk. A script string,
// because the guest's types hold no DOM.
function buildMarkupScript(limit: number): string {
  return `(() => {
  const address = location.href.split('#')[0];
  const limit = ${String(limit)};
  let markup = '';
  const walker = document.createTreeWalker(document.documentElement,
    NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT | NodeFilter.SHOW_COMMENT);
  for (let node = walker.currentNode; node !== null && markup.length < limit; node = walker.nextNode()) {
    if (node.nodeType === Node.ELEMENT_NODE) {
      markup += '<' + node.localName;
      for (const attribute of node.attributes) {
        if (markup.length >= limit) break;
        markup += ' ' + attribute.name + '="' + attribute.value.slice(0, limit - markup.length) + '"';
      }
      markup += '>';
    } else {
      markup += node.substringData(0, limit - markup.length);
    }
  }
  return { address, markup: markup.slice(0, limit) };
})()`;
}
