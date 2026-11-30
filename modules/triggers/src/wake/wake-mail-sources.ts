// A feature's own mailbox, as the core knows it: the ID of the source that reads it, and the key
// that tables store for it.
export interface WakeMailSource {
  readonly source: string;
  readonly key: string;
}

let current: readonly WakeMailSource[] = [];

// The own mailboxes that features fill. The server sets the list at the start of each server, before
// any part starts, and a feature that is off adds none. A key holds no colon, so that the stored
// key of an own mailbox never reads back as a connection's or a text source's.
export const wakeMailSources = {
  set: (next: readonly WakeMailSource[]): void => {
    const bad = next.find((entry) => entry.key.includes(':'));

    if (bad !== undefined) {
      throw new Error(`the key of an own mailbox holds no colon: ${bad.key}`);
    }

    current = next;
  },
  list: (): readonly WakeMailSource[] => current,
  hasKey: (key: string): boolean => current.some((entry) => entry.key === key),
  has: (source: string, key: string): boolean =>
    current.some((entry) => entry.source === source && entry.key === key),
};
