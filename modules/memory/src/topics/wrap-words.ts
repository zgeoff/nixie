const LINE_WIDTH = 100;

// Breaks the content into lines of at most 100 characters. The first starts with `first`, and each
// later one is indented under it.
export function wrapWords(content: string, first: string): readonly string[] {
  const hanging = ' '.repeat(first.length);
  const lines: string[] = [];
  let current = first;
  let isEmpty = true;

  for (const word of content.split(' ')) {
    if (!isEmpty && current.length + 1 + word.length > LINE_WIDTH) {
      lines.push(current);

      current = hanging;
      isEmpty = true;
    }

    let rest = isEmpty ? word : ` ${word}`;

    // A word wider than the room left is cut, so no line passes the width.
    while (current.length + rest.length > LINE_WIDTH && LINE_WIDTH > current.length) {
      const cut = pickCut(rest, LINE_WIDTH - current.length);

      lines.push(`${current}${rest.slice(0, cut)}`);

      current = hanging;
      rest = rest.slice(cut);
    }

    current = `${current}${rest}`;
    isEmpty = false;
  }

  lines.push(current);

  return lines;
}

// A cut inside a surrogate pair leaves both halves malformed, so the cut lands between code points
// and always keeps the first one.
function pickCut(text: string, room: number): number {
  let cut = 0;

  for (const character of text) {
    if (cut > 0 && cut + character.length > room) {
      break;
    }

    cut += character.length;
  }

  return cut;
}
