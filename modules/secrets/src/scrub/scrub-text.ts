import { scrubBytes } from './scrub-bytes.ts';
import type { ValueForm } from './types.ts';

export function scrubText(text: string, forms: readonly ValueForm[]): string {
  const bytes = Buffer.from(text, 'utf8');
  const scrubbed = scrubBytes(bytes, forms);

  // half of a character pair doesn't survive the bytes, so a text that holds no form stays as it was
  return scrubbed === bytes ? text : Buffer.from(scrubbed).toString('utf8');
}
