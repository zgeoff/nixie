import { decodeReferences } from '@heynixie/page-text';

// Kagi marks the words of the query in a title or a snippet with HTML tags, and escapes characters as
// HTML does.
export function toPlainText(html: string): string {
  return decodeReferences(html.replaceAll(/<[^>]*>/gu, ''));
}
