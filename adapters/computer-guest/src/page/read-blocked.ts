import type { Page, Response } from 'playwright-core';
import { z } from 'zod';
import { canBeBotChallenge, findBotChallenge } from './find-bot-challenge.ts';

const heldSchema = z.object({ address: z.string(), markup: z.string() });
const MARKUP_LIMIT_BYTES = 256 * 1024;

// Why a site's bot protection answered in place of the page, or null. The answer counts only while
// the tab still shows the document that it brought, because a challenge can send the tab on.
export async function readBlocked(page: Page, response: Response | null): Promise<string | null> {
  if (response === null || !canBeBotChallenge(response.status())) {
    return null;
  }

  const held: unknown = await page.evaluate(buildMarkupScript(MARKUP_LIMIT_BYTES));

  const parsed = heldSchema.parse(held);
  const [address] = response.url().split('#');

  return parsed.address === address
    ? findBotChallenge(response.status(), response.headers(), parsed.markup)
    : null;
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
