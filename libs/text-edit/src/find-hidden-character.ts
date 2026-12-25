const LINE_FEED = 10;
const LAST_16_BIT = 0xff_ff;

export interface HiddenCharacter {
  readonly line: number;
  readonly codePoint: string;
}

// The first character that hides text or turns its direction, with its line. A `for…of` over the
// text makes a string for each emoji and other character past the 16-bit range, and 10 MiB of them
// leaves over 100 MiB for the garbage collector.
export function findHiddenCharacter(text: string): HiddenCharacter | null {
  let line = 1;
  let index = 0;
  let previous = 0;

  while (index < text.length) {
    const codePoint = text.codePointAt(index) ?? 0;

    if (isHidden(codePoint) || (isVariationSelector(codePoint) && isVariationSelector(previous))) {
      return { line, codePoint: `U+${codePoint.toString(16).toUpperCase().padStart(4, '0')}` };
    }

    if (codePoint === LINE_FEED) {
      line += 1;
    }

    previous = codePoint;
    index += codePoint > LAST_16_BIT ? 2 : 1;
  }

  return null;
}

// The emoji variation selectors stay out of the ranges, because an emoji such as the warning sign
// needs one to render. A second one in a row changes nothing that shows, so it can only hide text.
const HIDDEN_RANGES: readonly (readonly [number, number])[] = [
  [0x00, 0x08],
  [0x0b, 0x0c],
  [0x0e, 0x1f],
  [0x7f, 0x9f],
  [0xad, 0xad],
  [0x3_4f, 0x3_4f],
  [0x6_1c, 0x6_1c],
  [0x11_5f, 0x11_60],
  [0x17_b4, 0x17_b5],
  [0x18_0e, 0x18_0e],
  [0x20_0b, 0x20_0f],
  [0x20_2a, 0x20_2e],
  [0x20_60, 0x20_64],
  [0x20_66, 0x20_6f],
  [0x31_64, 0x31_64],
  [0xfe_ff, 0xfe_ff],
  [0xff_a0, 0xff_a0],
  [0xff_f9, 0xff_fb],
  [0x1_d1_73, 0x1_d1_7a],
  [0xe_00_00, 0xe_00_7f],
  [0xe_01_00, 0xe_01_ef],
];

// `some` with a callback here makes a closure for every character of the text, and 10 MiB of text
// then leaves hundreds of MiB for the garbage collector.
function isHidden(codePoint: number): boolean {
  for (const [first, last] of HIDDEN_RANGES) {
    if (codePoint >= first && codePoint <= last) {
      return true;
    }
  }

  return false;
}

const FIRST_VARIATION_SELECTOR = 0xfe_00;
const LAST_VARIATION_SELECTOR = 0xfe_0f;

function isVariationSelector(codePoint: number): boolean {
  return codePoint >= FIRST_VARIATION_SELECTOR && codePoint <= LAST_VARIATION_SELECTOR;
}
