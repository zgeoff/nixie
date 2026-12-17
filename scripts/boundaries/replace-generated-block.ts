// Puts the block between the doc's two markers for its name, such as <!-- generated:packages -->
// and <!-- end generated:packages -->, and returns null when the doc lacks either marker.
export function replaceGeneratedBlock(doc: string, name: string, block: string): string | null {
  const start = `<!-- generated:${name} -->`;
  const end = `<!-- end generated:${name} -->`;
  const startIndex = doc.indexOf(start);
  const endIndex = doc.indexOf(end);

  if (startIndex === -1 || endIndex < startIndex) {
    return null;
  }

  return `${doc.slice(0, startIndex + start.length)}\n\n${block}\n\n${doc.slice(endIndex)}`;
}
