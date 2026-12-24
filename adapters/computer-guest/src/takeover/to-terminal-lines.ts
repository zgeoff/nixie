// the terminal's height, in lines
const VISIBLE_LINES = 32;
const ESCAPE = String.fromCodePoint(0x1b);
const BELL = String.fromCodePoint(7);

// A CSI sequence, an OSC sequence that ends with a bell or ST, and a two-byte sequence
const ESCAPE_PATTERN = new RegExp(
  `${ESCAPE}(?:\\[[0-?]*[ -/]*[@-~]|\\][^${BELL}${ESCAPE}]*(?:${BELL}|${ESCAPE}\\\\)|[@-Z\\\\-_])`,
  'gu',
);

// A sequence that wipes the screen: erase all or erase with scrollback, a full reset, and the home
// then erase below that `clear` prints
const RESET_PATTERN = new RegExp(`${ESCAPE}(?:\\[[23]J|c|\\[(?:1;1)?H${ESCAPE}\\[0?J)`, 'gu');

// The last lines that a terminal's log shows: what a clear or a reset wiped gone, its escape
// sequences gone, a carriage return taking the line back to its start, and a backspace taking a
// character off.
export function toTerminalLines(raw: string): string {
  const resets = [...raw.matchAll(RESET_PATTERN)];
  const lastReset = resets.at(-1);
  const shown = lastReset === undefined ? raw : raw.slice(lastReset.index + lastReset[0].length);
  const text = shown.replaceAll(ESCAPE_PATTERN, '');
  const lines: string[] = [];
  let line: string[] = [];
  let column = 0;

  for (const character of text) {
    if (character === '\n') {
      lines.push(line.join(''));

      line = [];
      column = 0;
    } else if (character === '\r') {
      column = 0;
    } else if (character === '\b') {
      column = Math.max(0, column - 1);
    } else if (character >= ' ' || character === '\t') {
      line[column] = character;
      column += 1;
    }
  }

  lines.push(line.join(''));

  return lines
    .slice(-VISIBLE_LINES)
    .map((entry) => entry.trimEnd())
    .join('\n')
    .trimEnd();
}
