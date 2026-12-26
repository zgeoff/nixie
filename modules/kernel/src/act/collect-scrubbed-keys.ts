// Each key with its scrubbed text. Two keys that scrub to the same text would drop one of their
// values, so a later one takes a number, and a key the scrub leaves alone keeps its name.
export function collectScrubbedKeys(
  keys: readonly string[],
  scrubText: (text: string) => string,
): ReadonlyMap<string, string> {
  const scrubbed = new Map(keys.map((key) => [key, scrubText(key)]));
  const taken = new Set(keys.filter((key) => scrubbed.get(key) === key));

  for (const [key, text] of scrubbed) {
    if (text === key) {
      continue;
    }

    let name = text;

    for (let count = 2; taken.has(name); count += 1) {
      name = scrubText(`${text} ${String(count)}`);
    }

    taken.add(name);
    scrubbed.set(key, name);
  }

  return scrubbed;
}
