// Says why a file cannot be read, so damage never reads as a forget.
export function describeUnreadable(file: string, kind: 'missing' | 'damaged'): string {
  return kind === 'missing'
    ? `No file ${file} is open to this conversation or task. It may have been forgotten.`
    : `The stored copy of the file ${file} is damaged, so nixie cannot read it.`;
}
