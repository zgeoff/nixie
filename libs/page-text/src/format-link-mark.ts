// Formats the mark that stands in a page's text where a link ends: the link's index between two
// private-use characters. The reader strips both characters from the page's own text, so every mark
// is one that the reader wrote.
export function formatLinkMark(index: number): string {
  return `\u{E000}${index}\u{E001}`;
}
