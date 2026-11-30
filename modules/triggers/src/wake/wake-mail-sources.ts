// A feature's own mailbox, as the core knows it: the ID of the source that reads it, and the key
// that tables store for it.
export interface WakeMailSource {
  readonly source: string;
  readonly key: string;
}

let current: readonly WakeMailSource[] = [];

// The own mailboxes that features fill. The server sets the list at the start of each server, before
// any part starts, and a feature that is off adds none.
export const wakeMailSources = {
  set: (next: readonly WakeMailSource[]): void => {
    current = next;
  },
  list: (): readonly WakeMailSource[] => current,
  hasKey: (key: string): boolean => current.some((entry) => entry.key === key),
  has: (source: string, key: string): boolean =>
    current.some((entry) => entry.source === source && entry.key === key),
};
