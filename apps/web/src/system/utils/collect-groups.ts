export function collectGroups<Item, Key>(
  items: readonly Item[],
  pickKey: (item: Item) => Key,
): Map<Key, Item[]> {
  const groups = new Map<Key, Item[]>();

  for (const item of items) {
    const key = pickKey(item);
    const group = groups.get(key);

    if (group === undefined) {
      groups.set(key, [item]);
    } else {
      group.push(item);
    }
  }

  return groups;
}
