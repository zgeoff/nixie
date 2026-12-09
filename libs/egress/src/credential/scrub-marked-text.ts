import type { MarkedForm } from './build-guarded-forms';
import { scrubMarkedBytes } from './scrub-marked-bytes';

export function scrubMarkedText(text: string, marked: readonly MarkedForm[]): string {
  return Buffer.from(scrubMarkedBytes(Buffer.from(text, 'utf8'), marked)).toString('utf8');
}
