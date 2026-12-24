// A long text in parts of at most size characters, each cut after a line where one ends in its second
// half, and never in the middle of a control's name. The parts joined give the text back.
export function collectTextParts(text: string, size: number): readonly string[] {
  const parts: string[] = [];
  let rest = text;

  while (rest.length > size) {
    const end = pickEnd(rest, size);

    parts.push(rest.slice(0, end));

    rest = rest.slice(end);
  }

  return [...parts, rest];
}

const OPEN_CONTROL = /\u{E000}[^\u{E001}]*$/u;

function pickEnd(text: string, size: number): number {
  const line = text.lastIndexOf('\n', size - 1) + 1;

  if (line > size / 2) {
    return line;
  }

  const open = OPEN_CONTROL.exec(text.slice(0, size));

  if (open !== null && open.index > 0) {
    return open.index;
  }

  // Never between the two halves of one character.
  return (text.codePointAt(size - 1) ?? 0) > 0xff_ff ? size - 1 : size;
}
