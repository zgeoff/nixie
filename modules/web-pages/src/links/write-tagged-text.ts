import type { WriteTx } from '@heynixie/kernel';
import type { WebScope, WebSettings } from '../types.ts';
import type { LinkedParts } from './collect-linked-parts.ts';
import { cutLinks } from './cut-links.ts';
import type { LinkLimits } from './cut-links.ts';
import { renderLinkedText } from './render-linked-text.ts';
import type { LinkedText } from './render-linked-text.ts';
import { writeLinkNumbers } from './write-link-numbers.ts';

interface ShownText {
  readonly transcriptID: string;

  // the page that the text is of, or null for a text of no page
  readonly pageURL: string | null;
  readonly limits: Pick<WebSettings, 'partBytes' | 'linkPathChars'>;
}

const LINK_LIMITS: LinkLimits = { links: 5000, targetChars: 1024 * 1024 };

// Numbers each link that the text marks, and writes its tag in the mark's place.
export async function writeTaggedText(
  tx: WriteTx<WebScope>,
  source: LinkedParts,
  shown: ShownText,
): Promise<LinkedText> {
  const linked = cutLinks(source, LINK_LIMITS);

  const urls = linked.parts.flatMap((part) => {
    const target = typeof part === 'string' ? undefined : linked.targets[part.link];

    return target === undefined ? [] : [target];
  });

  const numbers = await writeLinkNumbers(tx, shown.transcriptID, urls);

  return renderLinkedText(
    linked.parts,
    { pageURL: shown.pageURL, targets: linked.targets, numbers },
    { textBytes: shown.limits.partBytes, linkPathChars: shown.limits.linkPathChars },
  );
}
