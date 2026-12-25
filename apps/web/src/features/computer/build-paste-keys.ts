// The keys that type the text, by X11's number: a line break is Return, and a character has the number
// of its code. Any character outside ASCII is left out, because Chromium on the desktop drops a typed
// one.
export function buildPasteKeys(text: string): number[] {
  return Array.from(text.replaceAll(/\r\n?/gu, '\n'), (character) => pickKeysym(character)).filter(
    (keysym) => keysym !== null,
  );
}

const RETURN = 0xff_0d;
const TAB = 0xff_09;

function pickKeysym(character: string): number | null {
  if (character === '\n') {
    return RETURN;
  }

  if (character === '\t') {
    return TAB;
  }

  const codePoint = character.codePointAt(0) ?? 0;

  return codePoint >= 0x20 && codePoint < 0x7f ? codePoint : null;
}
