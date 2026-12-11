// The names, in their order, less each name equal to another apart from case. Of such names, only
// the one that sorts first stays, whatever order the list gives them, because a provider package
// can find a called tool by its name in any case and take the first match.
export function collectCaseDistinctNames(names: readonly string[]): string[] {
  const kept = new Map<string, string>();

  for (const name of names) {
    const folded = name.toLowerCase();
    const held = kept.get(folded);

    if (held === undefined || name < held) {
      kept.set(folded, name);
    }
  }

  return names.filter((name) => kept.get(name.toLowerCase()) === name);
}
