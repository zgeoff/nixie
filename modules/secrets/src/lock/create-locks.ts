import { NeedsUserError } from '@heynixie/kernel';
import type { ActionID, ServiceContext } from '@heynixie/kernel';
import { SecretRefusedError } from '../secret-refused-error.ts';
import { buildAddLockCopy } from './build-add-lock-copy.ts';
import { buildReplaceRecoveryCopy } from './build-replace-recovery-copy.ts';
import { buildReveal } from './build-reveal.ts';
import type { Revealed } from './build-reveal.ts';
import { buildSetUpLock } from './build-set-up-lock.ts';
import { openLockedValue } from './cipher/open-locked-value.ts';
import { createTapKeys } from './create-tap-keys.ts';
import { parseBase64url } from './parse-base64url.ts';
import { readHasPair } from './read-has-pair.ts';
import { readIsHeldBack } from './read-is-held-back.ts';
import { readLockNeeds } from './read-lock-needs.ts';
import { readLockView } from './read-lock-view.ts';
import { readOpenedValues } from './read-opened-values.ts';
import { readTapKey } from './read-tap-key.ts';
import type {
  AskedAct,
  GivenTapKey,
  KeyFor,
  LockNeeds,
  LockOptions,
  LockView,
  LocksKit,
  LocksReadTx,
  PasskeyAddition,
  Stored,
} from './types.ts';
import { writeIdlePairEnd } from './write-idle-pair-end.ts';
import { writeLockCopy } from './write-lock-copy.ts';
import { writeLockPartEnd } from './write-lock-part-end.ts';

const DROP_EVERY_MS = 30_000;
const END_IDLE_PAIR_EVERY_MS = 60 * 60_000;
const KEY_BYTES = 32;

export interface LocksPlan {
  readonly kit: LocksKit;
  readonly stored: Stored;

  // null in a distribution where nothing is locked
  readonly options: LockOptions | null;
  readonly getContext: () => ServiceContext;

  // Whether the secret's use says that you may see its value.
  readonly isRevealable: (ref: string) => boolean;
}

export type TapKeyRun =
  | { readonly kind: 'ran' }

  // The key opens nothing of that lock, or its passkey has ended. The work did not run.
  | { readonly kind: 'refused' };

// Does the call's work, given what to tell of the action that it starts. Its answer says whether the
// call newly did what you asked.
type TapWork = (noteAction: (actionID: ActionID) => void) => Promise<boolean>;

export type Locks = ReturnType<typeof createLocks>;

// The key pair of the locks, the copies of its private half, and the keys that taps bring.
export function createLocks(plan: LocksPlan) {
  const kit = plan.kit;
  const stored = plan.stored;
  const options = plan.options;
  const keys = createTapKeys(() => plan.getContext().clock.now());
  const readView = kit.readPort((tx) => readLockView(tx));
  const readNeeds = kit.readPort((tx, asked: AskedAct) => readLockNeeds(tx, options, asked));

  // Whether the key opens what the lock holds, for a passkey that has a copy.
  const readDoesOpen = kit.readPort(
    async (tx, given: Omit<GivenTapKey, 'key'>, key: Uint8Array) => {
      const copy = await tx.db
        .selectFrom('secrets_lock_copies')
        .select('passkey_id')
        .where('passkey_id', '=', given.passkeyID)
        .executeTakeFirst();

      const secrets = await stored.listLocked(tx, { lockID: given.lockID });

      return (
        copy !== undefined &&
        secrets.length > 0 &&
        secrets.every(
          (secret) => secret.locked !== null && openLockedValue(key, secret.locked) !== null,
        )
      );
    },
  );

  // Whether nothing of the action may use its key any more.
  const readIsOver = kit.readPort((tx, actionID: ActionID, heldAtMs: number) =>
    options === null
      ? Promise.resolve(true)
      : readIsHeldBack(tx, options, actionID, { heldAtMs, isYoursNow: false }),
  );

  // Whether the action still goes on after the call that brought its key. A failed read counts as no,
  // so its key goes.
  const readIsWaiting = async (actionID: ActionID): Promise<boolean> => {
    try {
      const isOver = await plan.getContext().read((tx) => readIsOver(tx.wired, actionID, tx.nowMs));

      return !isOver;
    } catch {
      return false;
    }
  };

  const readOpened = kit.readPort((tx, actionID: ActionID, refs: readonly string[]) =>
    readOpenedValues(tx, { keys, options, stored }, actionID, refs),
  );

  const readRevealed = async (
    tx: LocksReadTx,
    ref: string,
    actionID: ActionID,
  ): Promise<Revealed> => {
    if (!plan.isRevealable(ref)) {
      return { kind: 'not-found' };
    }

    const read = await stored.readValue(tx, ref);

    if (read.kind === 'present') {
      return { kind: 'opened', value: read.value };
    }

    // Nobody sees the private half of a key pair.
    if (read.kind === 'missing' || read.kind === 'key-pair') {
      return { kind: 'not-found' };
    }

    const [locked] = await stored.listLocked(tx, { refs: [ref] });

    const key =
      locked === undefined
        ? null
        : await readTapKey(tx, { keys, options, reader: 'apply' }, actionID, locked.lockID);

    const value =
      locked?.locked === undefined || locked.locked === null || key === null
        ? null
        : openLockedValue(key, locked.locked);

    return value === null ? { kind: 'locked' } : { kind: 'opened', value };
  };

  return {
    operations: {
      'secrets.set-up-lock': buildSetUpLock(kit, options),
      'secrets.add-lock-copy': buildAddLockCopy(kit, options),
      'secrets.replace-recovery-copy': buildReplaceRecoveryCopy(kit),
      'secrets.reveal': buildReveal(kit, readRevealed),
    },

    // Ends a pair that a forget left without a use, because you can't set up locks while one is there.
    // It waits while nixie is held, so it takes nothing from a store that was restored until you say
    // that it goes on.
    idlePairWorker: kit.worker({
      name: 'end-idle-pair',
      everyMs: END_IDLE_PAIR_EVERY_MS,
      wakesOn: { forgets: true },
      work: (context) => context.write((tx) => writeIdlePairEnd(tx)),
    }),

    // Drops a key at once on a pause or a stop, and when nobody asks for it in time.
    worker: kit.worker({
      name: 'drop-tap-keys',
      everyMs: DROP_EVERY_MS,
      runsWhileHeld: true,
      work: async (context) => {
        const held = keys.list();

        if (held.length === 0) {
          return;
        }

        const over = await context.read((tx) =>
          Promise.all(
            held.map(async (entry) => ({
              actionID: entry.actionID,
              isOver: await readIsOver(tx.wired, entry.actionID, entry.heldAtMs),
            })),
          ),
        );

        for (const entry of over) {
          if (entry.isOver) {
            keys.drop(entry.actionID);
          }
        }
      },
    }),

    readLock: (): Promise<LockView | null> => plan.getContext().read((tx) => readView(tx.wired)),
    readLockNeeds: (asked: AskedAct): Promise<LockNeeds | null> =>
      plan.getContext().read((tx) => readNeeds(tx.wired, asked)),

    runWithTapKey: async (
      given: GivenTapKey,
      keyFor: KeyFor,
      work: TapWork,
    ): Promise<TapKeyRun> => {
      const key = parseBase64url(given.key);

      if (key?.length !== KEY_BYTES) {
        return { kind: 'refused' };
      }

      const doesOpen = await plan.getContext().read((tx) => readDoesOpen(tx.wired, given, key));

      if (!doesOpen) {
        key.fill(0);

        return { kind: 'refused' };
      }

      const waitingID = keyFor === 'this-call' ? null : keyFor.actionID;
      const hold = keys.hold({ lockID: given.lockID, passkeyID: given.passkeyID, key }, waitingID);
      let isNewAndDone = false;

      try {
        const noteAction = keyFor === 'this-call' ? hold.note : () => {};

        isNewAndDone = await work(noteAction);
      } finally {
        // From here on the key is for an action that waits, so a pause takes it.
        hold.endCall();

        const actionID = hold.getActionID();
        const isWaiting = isNewAndDone && actionID !== null ? await readIsWaiting(actionID) : false;

        if (!isWaiting) {
          hold.drop();
        }
      }

      return { kind: 'ran' };
    },

    handlePasskeyAdded: kit.port(async (tx, added: PasskeyAddition) => {
      const lockCopy = added.lockCopy;

      if (lockCopy === null || added.allowedBy === null) {
        return;
      }

      const holder = await tx.db
        .selectFrom('secrets_lock_copies')
        .select('passkey_id')
        .where('passkey_id', '=', added.allowedBy)
        .executeTakeFirst();

      const hasPair = await readHasPair(tx, lockCopy.publicKeyDigest);

      if (holder !== undefined && hasPair) {
        await writeLockCopy(tx, { passkeyID: added.passkeyID, copy: lockCopy.copy });
      }
    }),

    handlePasskeyEnd: kit.port(async (tx, passkeyID: string) => {
      const copy = await tx.db
        .selectFrom('secrets_lock_copies')
        .select('event_id')
        .where('passkey_id', '=', passkeyID)
        .executeTakeFirst();

      if (copy === undefined) {
        return;
      }

      await writeLockPartEnd(tx, 'secrets_lock_copies', copy.event_id);
      await writeIdlePairEnd(tx);

      tx.afterCommit(() => {
        keys.dropPasskey(passkeyID);
      });
    }),

    // What would stay locked if this passkey ended, in words. Empty when another one opens it too.
    readPasskeyNeeds: kit.readPort(async (tx, passkeyID: string): Promise<readonly string[]> => {
      const view = await readLockView(tx);

      const [copy, ...others] = view?.copies ?? [];

      return view === null ||
        view.locked === 0 ||
        others.length > 0 ||
        copy?.passkeyID !== passkeyID
        ? []
        : [view.locked === 1 ? '1 locked secret' : `${view.locked} locked secrets`];
    }),

    // Opens locked secrets once for a send's attempt, with the key that the action's tap brought. Asks
    // you when it brought none.
    openLocked: async (
      actionID: ActionID,
      refs: readonly string[],
      signal: AbortSignal,
    ): Promise<ReadonlyMap<string, string>> => {
      const opened = await plan.getContext().read((tx) => readOpened(tx.wired, actionID, refs));

      // Whoever asked may have stopped during the read, and then the key stays for the next attempt.
      signal.throwIfAborted();

      // Another opening of the same action may have used the key up during the read.
      if (opened === null || keys.findKey(actionID, opened.lockID) === null) {
        throw new NeedsUserError('This needs something that is locked. Open it with your passkey.');
      }

      keys.drop(actionID);

      return opened.values;
    },

    // The key that this action's tap brought for the lock. Throws when it brought none.
    readKey: async (
      tx: LocksReadTx,
      actionID: ActionID | undefined,
      lockID: string,
    ): Promise<Uint8Array> => {
      const key =
        actionID === undefined
          ? null
          : await readTapKey(tx, { keys, options, reader: 'apply' }, actionID, lockID);

      if (key === null) {
        throw new SecretRefusedError('that secret is locked, so open it with your passkey first');
      }

      return key;
    },
    dropLock: keys.dropLock,
    clear: keys.clear,
  };
}
