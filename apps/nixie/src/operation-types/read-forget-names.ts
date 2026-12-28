// The name of each forget that a feature declares, one that only the assistant may use included. It
// reads the text of the table of who may use what, because the type check of a test under web/ takes
// browser types, which the code of the host fails.
export async function readForgetNames(): Promise<readonly string[]> {
  const source = await Bun.file(
    new URL('../start/build-nixie-capabilities.ts', import.meta.url),
  ).text();

  // the kernel's own forget belongs to no feature
  return [...source.matchAll(/^ {4}'(?<name>(?!kernel\.)[^'.]+\.forget(?:-[^']+)?)':/gmu)].flatMap(
    (match) => match.groups?.['name'] ?? [],
  );
}
