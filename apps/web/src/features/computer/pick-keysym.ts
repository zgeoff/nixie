// The keys with a name, by what a browser calls them, with the number that X11 has for each.
const NAMED_KEYS: Readonly<Record<string, number>> = {
  Backspace: 0xff_08,
  Tab: 0xff_09,
  Enter: 0xff_0d,
  Escape: 0xff_1b,
  Home: 0xff_50,
  ArrowLeft: 0xff_51,
  ArrowUp: 0xff_52,
  ArrowRight: 0xff_53,
  ArrowDown: 0xff_54,
  PageUp: 0xff_55,
  PageDown: 0xff_56,
  End: 0xff_57,
  Insert: 0xff_63,
  Shift: 0xff_e1,
  Control: 0xff_e3,
  CapsLock: 0xff_e5,
  Alt: 0xff_e9,
  AltGraph: 0xfe_03,
  Meta: 0xff_eb,
  Delete: 0xff_ff,
};

const FIRST_FUNCTION_KEY = 0xff_be;

// X11's number for a key as the browser names it, such as Enter, F5 or a. Null for one that has none.
export function pickKeysym(key: string): number | null {
  const named = NAMED_KEYS[key];

  if (named !== undefined) {
    return named;
  }

  const functionKey = /^F(?<number>[1-9]|1[0-2])$/u.exec(key);

  if (functionKey !== null) {
    return FIRST_FUNCTION_KEY + Number(functionKey.groups?.['number']) - 1;
  }

  const [character, ...rest] = [...key];

  if (character === undefined || rest.length > 0) {
    return null;
  }

  const codePoint = character.codePointAt(0) ?? 0;

  if (codePoint < 0x20 || (codePoint >= 0x7f && codePoint < 0xa0)) {
    return null;
  }

  return codePoint <= 0xff ? codePoint : 0x1_00_00_00 + codePoint;
}
