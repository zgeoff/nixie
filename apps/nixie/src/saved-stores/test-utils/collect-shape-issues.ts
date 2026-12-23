// Names each shape that the story writes and shapes.txt lacks, with the command that records it.
export function collectShapeIssues(
  written: readonly string[],
  recorded: readonly string[],
): readonly string[] {
  return written
    .filter((line) => !recorded.includes(line))
    .map((line) => `shapes.txt lacks this line; run bun run stores:save: ${line}`);
}
