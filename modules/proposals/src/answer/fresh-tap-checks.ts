import type { Kysely, Transaction } from 'kysely';
import type { SharedProposal } from './proposal-kind-handler';

// What a fresh tap opens: the action that the tap releases, and the subject whose secret the tap
// opens. Core never reads either beyond passing them on.
export interface FreshTapTarget {
  readonly actionID: string;
  readonly subject: string;

  // the version of the subject that the call's hash covers, or null when it covers none
  readonly revision: number | null;
}

export type FreshTapRefusal = 'no_prf' | 'prf_mismatch' | 'no_copy' | 'key_mismatch' | 'changed';

export interface FreshTapOpening {
  readonly target: FreshTapTarget;

  // the credential of the assertion that the server verified
  readonly credentialID: string;

  // opaque payloads that a feature reads, either of which may be absent; core passes them on unread
  readonly prf: unknown;
  readonly entryKey?: unknown;
}

// A feature's check of a call that needs a fresh tap, whatever the rules say: the window never
// covers it, a batch refuses it, a host command refuses it, and its card offers no always allow.
export interface FreshTapCheck {
  // the target of a proposal row whose call needs a fresh tap, or null
  readonly probeRow: (db: Kysely<unknown>, row: SharedProposal) => Promise<FreshTapTarget | null>;

  // the target of a queued action that needs a fresh tap now, or null
  readonly probeAction: (db: Kysely<unknown>, actionID: string) => Promise<FreshTapTarget | null>;

  // Checks the payloads against the verified credential and the subject, and holds what the tap
  // opens, in memory, for the action's next attempt. Null when it holds.
  readonly open: (
    tx: Transaction<unknown>,
    request: FreshTapOpening,
  ) => Promise<FreshTapRefusal | null>;

  // Runs what an opening left for after its commit, for a feature that has such work. The caller
  // awaits it once the answer that opened the tap has committed, and the answer stands whatever it
  // does.
  readonly settle?: (actionID: string) => Promise<void>;

  // Whether a tap's result is held for the action's next attempt, by the same test that the attempt
  // itself reads it under: a result that a pause, a stop or a close barred counts as none, and drops.
  readonly probeWanted: (actionID: string) => Promise<boolean>;

  // whether a tap's result sits in memory for the action, before any check that the action wants it
  readonly isHeld: (actionID: string) => boolean;

  // drops what a tap held for the action
  readonly drop: (actionID: string) => void;
}

const added = new Map<string, FreshTapCheck>();

// Each feature that needs a fresh tap adds one check, once it starts, and a feature that is off
// adds none. The server clears the list at the start of each server, before any part starts.
export const freshTapChecks = {
  add: (feature: string, check: FreshTapCheck): void => {
    added.set(feature, check);
  },

  // Removes the feature's check only while it is still the given one, so a later server's check
  // stays and another feature's check is never touched.
  remove: (feature: string, check: FreshTapCheck): void => {
    if (added.get(feature) === check) {
      added.delete(feature);
    }
  },
  clear: (): void => {
    added.clear();
  },
  list: (): readonly FreshTapCheck[] => [...added.values()],
};
