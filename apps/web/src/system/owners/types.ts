interface OwnerOption {
  readonly agentID: string;
  readonly label: string;
}

// The agents that items can belong to.
export interface ItemOwners {
  // false while there is one agent, when a page says nothing of whose an item is
  readonly isShown: boolean;
  readonly options: readonly OwnerOption[];
}

// What a row or a page knows of whose an item is.
export interface OwnedItem {
  readonly agentID: string | null;
  readonly isSystem: boolean;
}
