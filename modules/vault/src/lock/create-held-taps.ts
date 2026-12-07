import type { Clock } from '@heynixie/clock';

// How long a tap's key waits for its attempt. A claim that comes later, such as after a pause, finds
// no key and holds the action for a fresh tap.
export const tapLifetimeMs = 120_000;

export interface HeldTap {
  readonly entryID: string;
  readonly key: CryptoKey;

  // the head of the log when the tap opened the key, so a pause after it shows up even once resumed
  readonly sequence: number;

  // the credential whose PRF output opened the key, for an entry locked for its own passkeys; absent
  // for an entry sealed to the lock public key
  readonly openedBy?: string;
}

interface HeldEntry extends HeldTap {
  readonly expiresAtMs: number;
  readonly timer: ReturnType<typeof setTimeout>;
  isConfirmed: boolean;
}

// The secret key that a tap opened, by the action it opens it for. It lives in memory for one attempt
// of that action, and the attempt's end, a forget, the action's end and the tap's lifetime each drop
// it. Nothing here reaches a disk or a log.
export interface HeldTaps {
  readonly hold: (actionID: string, tap: HeldTap) => void;

  // marks the key as one whose answer committed, so a commit that finds no live action drops it
  readonly confirm: (actionID: string) => void;
  readonly read: (actionID: string) => HeldTap | null;
  readonly drop: (actionID: string) => void;

  // drops every key of the entry and returns the actions that held them
  readonly dropEntry: (entryID: string) => readonly string[];

  // the actions whose keys committed answers hold
  readonly listConfirmed: () => readonly string[];
}

export function createHeldTaps(clock: Pick<Clock, 'now'>): HeldTaps {
  const held = new Map<string, HeldEntry>();

  const drop = (actionID: string): void => {
    const entry = held.get(actionID);

    if (entry !== undefined) {
      clearTimeout(entry.timer);

      held.delete(actionID);
    }
  };

  return {
    hold: (actionID, tap) => {
      drop(actionID);

      const timer = setTimeout(() => {
        drop(actionID);
      }, tapLifetimeMs);

      timer.unref();

      held.set(actionID, {
        ...tap,
        expiresAtMs: clock.now() + tapLifetimeMs,
        timer,
        isConfirmed: false,
      });
    },
    confirm: (actionID) => {
      const entry = held.get(actionID);

      if (entry !== undefined) {
        entry.isConfirmed = true;
      }
    },
    read: (actionID) => {
      const entry = held.get(actionID);

      if (entry === undefined) {
        return null;
      }

      if (clock.now() >= entry.expiresAtMs) {
        drop(actionID);

        return null;
      }

      return {
        entryID: entry.entryID,
        key: entry.key,
        sequence: entry.sequence,
        ...(entry.openedBy === undefined ? {} : { openedBy: entry.openedBy }),
      };
    },
    drop,
    dropEntry: (entryID) => {
      const dropped = [...held].filter(([, entry]) => entry.entryID === entryID);

      for (const [actionID] of dropped) {
        drop(actionID);
      }

      return dropped.map(([actionID]) => actionID);
    },
    listConfirmed: () => [...held].filter(([, entry]) => entry.isConfirmed).map(([id]) => id),
  };
}
