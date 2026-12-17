// The effects of each v1 tool, from the table and from the snapshot in force together. An allow then
// keeps a tool only when it lists every one, and a hold takes it on any one, so neither source alone
// can let more through than v1 did.
export function collectV1ToolEffects(
  table: ReadonlyMap<string, readonly string[]>,
  snapshot: ReadonlyMap<string, readonly string[]>,
): ReadonlyMap<string, readonly string[]> {
  const names = [...new Set([...table.keys(), ...snapshot.keys()])];

  return new Map(
    names.map((name) => [
      name,
      [...new Set([...(table.get(name) ?? []), ...(snapshot.get(name) ?? [])])].toSorted(),
    ]),
  );
}
