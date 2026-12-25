// The number of a link ID as the assistant gives it back: L12, or the whole tag as a page showed it,
// such as [L40 · tides.test/docs/…]. Null for anything else.
export function parseLinkNumber(text: string): number | null {
  const digits = /^\[?L(?<number>\d{1,15})(?: · .*)?\]?$/iu.exec(text.trim())?.groups?.['number'];

  return digits === undefined ? null : Number(digits);
}
