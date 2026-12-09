import type { MarkedForm } from './build-guarded-forms';
import { buildLiteralPattern } from './build-literal-pattern';

// Whether the text holds any of the forms. The text is read as its UTF-8 bytes in latin1, as every
// scrub reads it, so a form matches here exactly where a scrub would cut it.
export function hasMarkedForm(text: string, marked: readonly MarkedForm[]): boolean {
  const latin1 = Buffer.from(text, 'utf8').toString('latin1');

  return marked.some((entry) => {
    if (entry.form === '') {
      return false;
    }

    const pattern = typeof entry.form === 'string' ? buildLiteralPattern(entry.form) : entry.form;

    return new RegExp(pattern.source, pattern.flags.replace('g', '')).test(latin1);
  });
}
