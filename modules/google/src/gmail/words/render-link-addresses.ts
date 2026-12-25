import { parseLinkMarks } from '@heynixie/page-text';
import type { LinkedText } from '../../types.ts';

// The text with the address of each link beside the link's words, for an app that gives links no IDs.
export function renderLinkAddresses(read: LinkedText): string {
  return parseLinkMarks(read.text)
    .map((part) => (typeof part === 'string' ? part : `(${read.links[part.link] ?? ''})`))
    .join('');
}
