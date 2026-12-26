// Part of a text, by code points in place of code units, so no cut leaves half of a character.
export function sliceCodePoints(text: string, start: number, end?: number): string {
  return (text.match(/./gsu) ?? []).slice(start, end).join('');
}
