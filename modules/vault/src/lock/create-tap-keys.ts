import type { ActionID } from '@heynixie/kernel';
import { TAP_KEY_LIFETIME_MS } from './constants.ts';

interface TapKey {
  readonly lockID: string;
  readonly key: Uint8Array;
  readonly passkeyID: string;
}

interface HeldTapKey extends TapKey {
  readonly heldAtMs: number;

  // Whether the call that brought the key still goes on, so the key is for what you do right now. An
  // action that outlives its call waits, as one on a card does.
  readonly isOfOpenCall: boolean;
}

interface Entry extends HeldTapKey {
  // null until the action that this call starts has its ID
  actionID: ActionID | null;
  isOfOpenCall: boolean;
}

interface KeyHold {
  // Ties the key to the action that the call started.
  readonly note: (actionID: ActionID) => void;
  readonly getActionID: () => ActionID | null;

  // Says that the call is over, so the key is now one of an action that waits.
  readonly endCall: () => void;
  readonly drop: () => void;
}

export interface TapKeys {
  // actionID is the action that waits for the key, or null for the one that this call starts.
  readonly hold: (given: TapKey, actionID: ActionID | null) => KeyHold;

  // The key that a tap gave this action for this lock, until its time is up.
  readonly findKey: (actionID: ActionID, lockID: string) => HeldTapKey | null;
  readonly drop: (actionID: ActionID) => void;
  readonly dropLock: (lockID: string) => void;
  readonly dropPasskey: (passkeyID: string) => void;

  // Each action that a key is held for, once those past their time are dropped.
  readonly list: () => readonly { readonly actionID: ActionID; readonly heldAtMs: number }[];
  readonly clear: () => void;
}

// The keys that taps brought, each for one lock and one action. They live in this memory alone, so a
// restart loses them.
export function createTapKeys(now: () => number): TapKeys {
  const entries = new Set<Entry>();

  const dropWhere = (isDropped: (entry: Entry) => boolean): void => {
    for (const entry of entries) {
      if (isDropped(entry)) {
        entry.key.fill(0);
        entries.delete(entry);
      }
    }
  };

  const dropLapsed = (): void => {
    const nowMs = now();

    dropWhere((entry) => nowMs - entry.heldAtMs >= TAP_KEY_LIFETIME_MS || nowMs < entry.heldAtMs);
  };

  return {
    hold: (given, actionID) => {
      dropLapsed();

      const entry: Entry = {
        ...given,
        heldAtMs: now(),
        actionID,
        isOfOpenCall: actionID === null,
      };

      entries.add(entry);

      return {
        note: (started) => {
          entry.actionID = started;
        },
        getActionID: () => entry.actionID,
        endCall: () => {
          entry.isOfOpenCall = false;
        },
        drop: () => {
          dropWhere((held) => held === entry);
        },
      };
    },
    findKey: (actionID, lockID) => {
      dropLapsed();

      const found = [...entries].findLast(
        (entry) => entry.actionID === actionID && entry.lockID === lockID,
      );

      // A drop fills the held key with zeros, and a value sealed under zeros would open for anyone, so
      // whoever uses the key gets a copy.
      return found === undefined ? null : { ...found, key: new Uint8Array(found.key) };
    },
    drop: (actionID) => {
      dropWhere((entry) => entry.actionID === actionID);
    },
    dropLock: (lockID) => {
      dropWhere((entry) => entry.lockID === lockID);
    },
    dropPasskey: (passkeyID) => {
      dropWhere((entry) => entry.passkeyID === passkeyID);
    },
    list: () => {
      dropLapsed();

      return [...entries].flatMap((entry) =>
        entry.actionID === null ? [] : [{ actionID: entry.actionID, heldAtMs: entry.heldAtMs }],
      );
    },
    clear: () => {
      dropWhere(() => true);
    },
  };
}
