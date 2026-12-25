import { parseLinkMarks } from '@heynixie/page-text';
import type { LinkedText } from '../types.ts';
import { escapeLinkTags } from './escape-link-tags.ts';

// The text with the whole address of each link where its mark stands, for a nixie that opens no link by
// an ID.
export function renderPlainLinks(read: LinkedText): string {
  return parseLinkMarks(read.text)
    .map((part) =>
      typeof part === 'string'
        ? escapeLinkTags(part)
        : `<${escapeLinkTags(read.links[part.link] ?? '')}>`,
    )
    .join('');
}
