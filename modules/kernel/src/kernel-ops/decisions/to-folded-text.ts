// The form a query compares, so a word matches whatever its case or Unicode spelling.
export function toFoldedText(text: string): string {
  return text.normalize('NFKC').toLocaleLowerCase('en-US');
}
