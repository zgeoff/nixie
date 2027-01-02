import { stripLinkMarks } from './strip-link-marks.ts';

// Takes from an outside text what reads like nixie's own mark or tag of a link, such as
// [L7 · bank.example], so every one that the assistant sees is nixie's. A character that shows nothing
// hides no such text, and neither does a wide form of the bracket or the letter.
export function escapeLinkTags(text: string): string {
  return stripLinkMarks(text).replaceAll(
    /[[\u{FF3B}](?=[\s\p{C}\p{M}\p{DI}]*[Ll\u{FF2C}\u{FF4C}][\s\p{C}\p{M}\p{DI}]*\p{Nd})/gu,
    '(',
  );
}
