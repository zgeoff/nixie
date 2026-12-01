// The bytes of a text of single-byte characters, as a file format spells its tags.
export function toASCIIBytes(text: string): number[] {
  return [...text].map((letter) => letter.codePointAt(0) ?? 0);
}
