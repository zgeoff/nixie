const READ_START = /^\s*(?:select|with|values)\b/iu;

const WRITE_WORD =
  /\b(?:insert|update|delete|replace|create|drop|alter|pragma|attach|detach|vacuum|reindex|analyze|savepoint|release|begin|commit|rollback)\b(?!\s*\()/iu;

// One statement that only reads. A CTE can end in a write, and a second statement could do
// anything, so either refuses. Quoted text and comments are blanked first, so a semicolon or a
// write word inside them counts for nothing. Text that leaves a quote or comment open refuses.
export function isReadStatement(text: string): boolean {
  const blanked = blankQuotesAndComments(text);

  if (blanked === null) {
    return false;
  }

  const statement = blanked.trim().replace(/;\s*$/u, '');

  if (!READ_START.test(statement) || statement.includes(';')) {
    return false;
  }

  return !/^\s*with\b/iu.test(statement) || !WRITE_WORD.test(statement);
}

const CLOSERS: Readonly<Record<string, string>> = { "'": "'", '"': '"', '`': '`', '[': ']' };

function blankQuotesAndComments(text: string): string | null {
  let blanked = '';
  let index = 0;

  while (index < text.length) {
    const char = text.charAt(index);
    const pair = text.slice(index, index + 2);
    const closer = CLOSERS[char];
    let end: number | null;

    if (closer !== undefined) {
      end = findQuoteEnd(text, index + 1, closer);
    } else if (pair === '--') {
      const lineEnd = text.indexOf('\n', index);

      end = lineEnd === -1 ? text.length : lineEnd;
    } else if (pair === '/*') {
      const commentEnd = text.indexOf('*/', index + 2);

      end = commentEnd === -1 ? null : commentEnd + 2;
    } else {
      blanked += char;
      index += 1;
      continue;
    }

    if (end === null) {
      return null;
    }

    blanked += ' ';
    index = end;
  }

  return blanked;
}

// SQL escapes a quote inside quoted text by doubling it. Returns the index after the closing
// quote, or null when none closes it.
function findQuoteEnd(text: string, from: number, closer: string): number | null {
  let index = from;

  while (index < text.length) {
    const found = text.indexOf(closer, index);

    if (found === -1) {
      return null;
    }

    if (closer !== ']' && text.charAt(found + 1) === closer) {
      index = found + 2;
      continue;
    }

    return found + 1;
  }

  return null;
}
