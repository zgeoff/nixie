import type { Actor, WiredReadPort } from '@heynixie/kernel';

// What one caller may read and change among versioned items.
export type Reach =
  | { readonly kind: 'every' }
  | {
      // its own items, and the system ones
      readonly kind: 'agent';
      readonly agentID: string;

      // The actors whose items are its own. The original agent has every maker except the other
      // agents, so it also has what no agent made.
      readonly makers: Makers;
    };

export type Makers = { readonly only: string } | { readonly except: readonly string[] };

// The distribution supplies one of these to each feature that keeps items with a reach.
export interface AgentLookup {
  // null for an actor that is neither the user, the host nor an agent
  readonly readReach: WiredReadPort<[actor: Pick<Actor, 'id'>], Reach | null>;

  // The agent that an item's first actor stands for. The original agent, when that actor is no
  // agent.
  readonly readAgentID: WiredReadPort<[makerActorID: string], string>;
}

// What decides whose an item is and who else reads it.
export interface ItemOwner {
  // the actor behind the item's first version
  readonly makerActorID: string;
  readonly isSystem: boolean;
}

// An item within a caller's reach, as the caller is told of it.
export interface HeldItem {
  readonly agentID: string;
  readonly isSystem: boolean;

  // whether the caller made it, which the user and the host always count as
  readonly isOwn: boolean;
}

// Narrows a list or a search to one agent's items, or to the system ones.
export type Whose = { readonly agentID: string } | 'system';
