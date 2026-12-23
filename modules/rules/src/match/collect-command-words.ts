// A run of text that a shell reads as itself: plain characters, or a quoted text with nothing in it
// that a shell gives a meaning.
const WORD_PART = /[\p{L}\p{N}_\-.,/:=@%+~]+|'[^'\p{Cc}]*'|"[^"$`\\!\p{Cc}]*"/uy;

// The words of a command line that runs one plain command, with their quotes taken off, or null for
// any other: a second command, a redirect, a variable, a pattern, or anything this can't read.
export function collectCommandWords(command: string): readonly string[] | null {
  const words: string[] = [];
  const text = command.replaceAll(/^[ \t]+|[ \t]+$/gu, '');
  let word: string | null = null;
  let at = 0;

  while (at < text.length) {
    if (text[at] === ' ' || text[at] === '\t') {
      words.push(...(word === null ? [] : [word]));

      word = null;
      at += 1;
      continue;
    }

    WORD_PART.lastIndex = at;

    const part = WORD_PART.exec(text)?.[0];

    if (part === undefined) {
      return null;
    }

    word = `${word ?? ''}${/^['"]/u.test(part) ? part.slice(1, -1) : part}`;
    at += part.length;
  }

  words.push(...(word === null ? [] : [word]));

  const [name] = words;

  // A setting before the command, such as PATH=/tmp ls, changes what runs.
  return name === undefined || name === '' || /[\s=]/u.test(name) ? null : words;
}
