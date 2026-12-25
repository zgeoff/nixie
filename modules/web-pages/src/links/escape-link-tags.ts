// Takes the bracket from each text of an outside page or mail that reads like a link tag, such as
// [L7 · bank.example], so every tag that the assistant sees is one that nixie wrote. A character that
// shows nothing hides no such text, and neither does a wide form of the bracket or the letter.
export function escapeLinkTags(text: string): string {
  return text.replaceAll(
    /[[\u{FF3B}](?=[\s\p{C}\p{M}\p{DI}]*[Ll\u{FF2C}\u{FF4C}][\s\p{C}\p{M}\p{DI}]*\p{Nd})/gu,
    '(',
  );
}
