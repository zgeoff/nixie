import { scrubBytes } from './scrub-bytes.ts';
import type { ValueForm } from './types.ts';

export function scrubText(text: string, forms: readonly ValueForm[]): string {
  return Buffer.from(scrubBytes(Buffer.from(text, 'utf8'), forms)).toString('utf8');
}
