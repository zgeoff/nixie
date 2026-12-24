const MAX_LINE_CHARACTERS = 200;

export interface CutLine {
  readonly text: string;
  readonly isCut: boolean;
}

// The first line of a text that has words in it, cut to 200 characters.
export function cutToLine(text: string): CutLine {
  const whole = text.trim();
  const line = whole.split('\n')[0]?.trim() ?? '';
  const characters = [...line];

  return characters.length > MAX_LINE_CHARACTERS
    ? { text: `${characters.slice(0, MAX_LINE_CHARACTERS - 1).join('')}…`, isCut: true }
    : { text: line, isCut: line !== whole };
}
