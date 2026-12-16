// Says why a stored file cannot be read, so damage never reads as a forget.
export function describeUnreadable(file: string, kind: 'erased' | 'damaged'): string {
  return kind === 'erased'
    ? `The file ${file} was forgotten.`
    : `The stored copy of the file ${file} is damaged, so nixie cannot read it.`;
}
