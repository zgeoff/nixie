import type { WriteTx } from '@heynixie/kernel';
import type { WebScope, WebSettings } from '../types.ts';
import type { LinkedParts } from './collect-linked-parts.ts';
import { renderLinkedText } from './render-linked-text.ts';
import type { LinkedText } from './render-linked-text.ts';
import { writeLinkNumbers } from './write-link-numbers.ts';

interface ShownText {
  readonly transcriptID: string;

  // the page that the text is of, or null for a text of no page
  readonly pageURL: string | null;
  readonly limits: Pick<WebSettings, 'partBytes' | 'linkPathChars'>;
}

// Numbers each link that the text marks, and writes its tag in the mark's place.
export async function writeTaggedText(
  tx: WriteTx<WebScope>,
  linked: LinkedParts,
  shown: ShownText,
): Promise<LinkedText> {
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
