export interface RuleSentencePart {
  readonly kind: 'text' | 'strong' | 'code';
  readonly text: string;
}

// The rules write a rule as a sentence with two marks only: `**` around the ruling, and around each
// value a fence of more backticks than the value holds in a row. A mark that nothing closes is text.
export function parseRuleSentence(sentence: string): RuleSentencePart[] {
  const parts: RuleSentencePart[] = [];
  let text = '';
  let index = 0;

  while (index < sentence.length) {
    const mark = pickMark(sentence, index);
    const end = mark === null ? null : findClosing(sentence, mark, index + mark.length);

    if (mark === null || end === null) {
      const plain = mark ?? sentence.charAt(index);

      text += plain;
      index += plain.length;
      continue;
    }

    if (text !== '') {
      parts.push({ kind: 'text', text });

      text = '';
    }

    const marked = sentence.slice(index + mark.length, end);

    // a space pads a value inside a fence of two or more, so its own backticks stay apart from it
    const value = mark.startsWith('``') ? marked.slice(1, -1) : marked;

    parts.push({ kind: mark === '**' ? 'strong' : 'code', text: value });

    index = end + mark.length;
  }

  if (text !== '') {
    parts.push({ kind: 'text', text });
  }

  return parts;
}

function pickMark(sentence: string, index: number): string | null {
  if (sentence.startsWith('**', index)) {
    return '**';
  }

  const fence = /^`+/u.exec(sentence.slice(index));

  return fence === null ? null : fence[0];
}

// A fence closes only at a run of just as many backticks, so a shorter run inside it is text.
function findClosing(sentence: string, mark: string, from: number): number | null {
  if (mark === '**') {
    const end = sentence.indexOf(mark, from);

    return end === -1 ? null : end;
  }

  for (const run of sentence.matchAll(/`+/gu)) {
    if (run.index >= from && run[0].length === mark.length) {
      return run.index;
    }
  }

  return null;
}
