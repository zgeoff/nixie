import type { WiredRead } from '@heynixie/kernel';
import { isOwnMaker } from './is-own-maker.ts';
import type { AgentLookup, HeldItem, ItemOwner, Reach, Whose } from './types.ts';

export interface HeldQuery {
  readonly agents: AgentLookup;
  readonly reach: Reach;

  // leaves out every item that isn't this agent's, or isn't system
  readonly whose?: Whose | undefined;
}

// The items within the caller's reach, by item ID. An item outside it is left out, so every reader
// treats it as one that doesn't exist.
export async function readHeldItems(
  wired: WiredRead,
  owners: ReadonlyMap<string, ItemOwner>,
  query: HeldQuery,
): Promise<ReadonlyMap<string, HeldItem>> {
  const agentIDs = new Map<string, string>();
  const held = new Map<string, HeldItem>();

  for (const [itemID, owner] of owners) {
    const isOwn = isOwnMaker(query.reach, owner.makerActorID);

    if (!isOwn && !owner.isSystem) {
      continue;
    }

    let agentID = agentIDs.get(owner.makerActorID);

    if (agentID === undefined) {
      agentID = await query.agents.readAgentID(wired, owner.makerActorID);

      agentIDs.set(owner.makerActorID, agentID);
    }

    const item = { agentID, isSystem: owner.isSystem, isOwn };

    if (isWhose(item, query.whose)) {
      held.set(itemID, item);
    }
  }

  return held;
}

// Whether an item is one that a list or a search narrowed to this keeps.
export function isWhose(item: HeldItem, whose: Whose | undefined): boolean {
  if (whose === undefined) {
    return true;
  }

  return whose === 'system' ? item.isSystem : item.agentID === whose.agentID;
}
