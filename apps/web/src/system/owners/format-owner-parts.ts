import type { ItemOwners, OwnedItem } from './types.ts';

// What a row says of whose an item is: the mark, and from the second agent on, the agent's name.
export function formatOwnerParts(item: OwnedItem, owners: ItemOwners): readonly string[] {
  const mark = item.isSystem ? ['System'] : [];

  if (!owners.isShown || item.agentID === null) {
    return mark;
  }

  const owner = owners.options.find((option) => option.agentID === item.agentID);

  return [...mark, owner?.label ?? 'A forgotten agent'];
}
