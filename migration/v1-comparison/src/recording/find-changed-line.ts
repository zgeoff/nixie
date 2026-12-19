// Returns the number, from 1, of the first line where the two texts differ, or null when they match.
export function findChangedLine(before: string, after: string): number | null {
  if (before === after) {
    return null;
  }

  const beforeLines = before.split('\n');
  const afterLines = after.split('\n');
  const longest = Math.max(beforeLines.length, afterLines.length);

  const index = Array.from({ length: longest }, (_, line) => line).find(
    (line) => beforeLines[line] !== afterLines[line],
  );

  return index === undefined ? null : index + 1;
}
