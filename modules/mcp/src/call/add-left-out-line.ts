// The text with a last line that counts the parts of an answer that nixie could not keep.
export function addLeftOutLine(text: string, count: number): string {
  if (count === 0) {
    return text;
  }

  const line = `[nixie left out ${count === 1 ? '1 part' : `${count} parts`} of the answer]`;

  return text === '' ? line : `${text}\n\n${line}`;
}
