// Replaces the version of nixie in a transcript's status lines with a mark, because each release changes
// v2's while v1's recording keeps its own.
export function maskNixieVersion(text: string): string {
  return text.replaceAll(/(?<=^- nixie version: )\S+$/gmu, '<version>');
}
