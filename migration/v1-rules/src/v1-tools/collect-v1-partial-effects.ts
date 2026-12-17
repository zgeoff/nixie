// The effects v1 declared on only some calls of each tool: the ones its code added at a call's
// prepare step, and the ones the code table gives a tool that the snapshot in force lists without.
export function collectV1PartialEffects(
  conditional: ReadonlyMap<string, readonly string[]>,
  table: ReadonlyMap<string, readonly string[]>,
  snapshot: ReadonlyMap<string, readonly string[]>,
): ReadonlyMap<string, readonly string[]> {
  const names = [...new Set([...conditional.keys(), ...snapshot.keys()])];

  return new Map(
    names
      .map((name): [string, string[]] => {
        const listed = snapshot.get(name);

        const removed =
          listed === undefined
            ? []
            : (table.get(name) ?? []).filter((effect) => !listed.includes(effect));

        return [name, [...new Set([...(conditional.get(name) ?? []), ...removed])].toSorted()];
      })
      .filter(([, effects]) => effects.length > 0),
  );
}
