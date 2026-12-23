// The name of each operation in the generated types, for a test that checks a list against them all.
export async function readOperationNames(): Promise<readonly string[]> {
  const source = await Bun.file(new URL('../../web/operations.ts', import.meta.url)).text();

  return [...source.matchAll(/^ {4}readonly '(?<name>[^']+)': \{$/gmu)].flatMap(
    (match) => match.groups?.['name'] ?? [],
  );
}
