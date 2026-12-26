import { renderMisleadingMarks } from './render-misleading-marks.ts';

const NAME = /^[\w@*][\w@*./:-]*$/u;
const NEEDS_ESCAPES = /["\p{Cc}]/u;

// Text as a value in a sentence with no Markdown. A name stands as it is. Any other text is quoted, so
// its own words never read as part of the sentence, and empty text is the plain word "empty".
export function renderPlainValue(text: string): string {
  if (text === '') {
    return 'empty';
  }

  if (NAME.test(text) && text !== 'empty') {
    return text;
  }

  // Escapes would show a pattern's backslashes twice, so only text that needs them gets them.
  const quoted = NEEDS_ESCAPES.test(text) ? JSON.stringify(text) : `"${text}"`;

  return renderMisleadingMarks(quoted);
}
