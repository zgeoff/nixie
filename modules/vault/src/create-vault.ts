import { files } from '@heynixie/files';
import { defineFeature } from '@heynixie/kernel';
import type {
  ActionID,
  Clock,
  EventEnvelope,
  SubjectRef,
  WiredRead,
  WiredReadPort,
} from '@heynixie/kernel';
import { SecretRefusedError, parseBase64url, secrets } from '@heynixie/secrets';
import type {
  KeyHolder,
  PutResult,
  PutSecret,
  PutTx,
  RemoveOptions,
  ValueKey,
} from '@heynixie/secrets';
import { timers } from '@heynixie/timers';
import { listCards } from './card/list-cards.ts';
import { readCard } from './card/read-card.ts';
import { readRevealRefusal } from './card/read-reveal-refusal.ts';
import { sealCard } from './card/seal-card.ts';
import type { SealedCard } from './card/seal-card.ts';
import { ENTRY_SUBJECT_TYPE, PAGE_KINDS } from './constants.ts';
import { buildAddEntry } from './entry/build-add-entry.ts';
import { buildEditEntry } from './entry/build-edit-entry.ts';
import { buildForgetEntry } from './entry/build-forget-entry.ts';
import { buildLockEntry } from './entry/build-lock-entry.ts';
import { buildReadEntries } from './entry/build-read-entries.ts';
import { buildUnlockEntry } from './entry/build-unlock-entry.ts';
import { writeEntryOverdue } from './entry/write-entry-overdue.ts';
import { buildAddSite } from './fill/build-add-site.ts';
import { buildChangePassword } from './fill/build-change-password.ts';
import { buildFillInputs } from './fill/build-fill-inputs.ts';
import { buildInspect } from './fill/build-inspect.ts';
import { buildListAccounts } from './fill/build-list-accounts.ts';
import { buildSignIn } from './fill/build-sign-in.ts';
import { buildSignUp } from './fill/build-sign-up.ts';
import { buildAddGroup } from './group/build-add-group.ts';
import { buildRemoveGroup } from './group/build-remove-group.ts';
import { buildSetDefaultGroup } from './group/build-set-default-group.ts';
import { writeFirstGroup } from './group/write-first-group.ts';
import { buildAddLockCopy } from './lock/build-add-lock-copy.ts';
import { buildReadLock } from './lock/build-read-lock.ts';
import { buildReplaceRecoveryCopy } from './lock/build-replace-recovery-copy.ts';
import { buildSetUpLock } from './lock/build-set-up-lock.ts';
import { LOCK_KINDS } from './lock/constants.ts';
import { createTapKeys } from './lock/create-tap-keys.ts';
import { LOCKS_PROJECTION } from './lock/locks-projection.ts';
import { readEntryKey } from './lock/read-entry-key.ts';
import { readHasCopy } from './lock/read-has-copy.ts';
import { readHasPair } from './lock/read-has-pair.ts';
import { readIsHeldBack } from './lock/read-is-held-back.ts';
import { readLockNeeds } from './lock/read-lock-needs.ts';
import { readLockView } from './lock/read-lock-view.ts';
import { readTapKey } from './lock/read-tap-key.ts';
import type {
  AskedAct,
  Entries,
  GivenTapKey,
  KeyFor,
  LockOptions,
  LocksReadTx,
  PasskeyAddition,
} from './lock/types.ts';
import { writeEndedCopies } from './lock/write-ended-copies.ts';
import { writeIdleLockEnd } from './lock/write-idle-lock-end.ts';
import { writeIdlePairEnd } from './lock/write-idle-pair-end.ts';
import { writeLockCopy } from './lock/write-lock-copy.ts';
import { writeLockPartEnd } from './lock/write-lock-part-end.ts';
import { writeLock } from './lock/write-lock.ts';
import { writeOldPagesEnd } from './page/write-old-pages-end.ts';
import { VAULT_MIGRATIONS } from './schema/vault-migrations.ts';
import { ENTRIES_PROJECTION } from './state/entries-projection.ts';
import { GROUPS_PROJECTION } from './state/groups-projection.ts';
import { PAGES_PROJECTION } from './state/pages-projection.ts';
import { readNamedGroups } from './state/read-named-groups.ts';
import { readWaitingEntries } from './state/read-waiting-entries.ts';
import type {
  Card,
  PageView,
  VaultBrowser,
  VaultReadTx,
  VaultScope,
  VaultTables,
} from './types.ts';

const HOLDS_LOCK: ReadonlySet<string> = new Set(Object.values(LOCK_KINDS));

const MAKE_FIRST_GROUP_EVERY_MS = 60 * 60_000;
const DROP_OLD_PAGES_EVERY_MS = 24 * 60 * 60_000;
const DROP_EVERY_MS = 30_000;
const END_IDLE_PAIR_EVERY_MS = 60 * 60_000;
const KEY_BYTES = 32;

export interface VaultOptions<View extends PageView = PageView> extends LockOptions {
  // The clock that the host runs on, for the lifetime of a tap's key.
  readonly clock: Pick<Clock, 'now'>;

  // The browser whose pages nixie signs in on.
  readonly browser: VaultBrowser<View>;

  // Whether a move of an entry from one group to another lets nixie do more without asking.
  readonly isWider: WiredReadPort<[from: SubjectRef, to: SubjectRef], boolean>;

  // Whether the mail of an account with that username reaches the assistant, which can then reset the
  // account's password by mail.
  readonly readGetsMail: WiredReadPort<[username: string | null], boolean>;

  // False while the wallet is off. The cards that nixie has are then listed and take no change.
  readonly takesCards: boolean;

  // what the assistant calls you
  readonly ownerName: string;

  // how long a sign-up stays unfinished before you are told
  readonly pendingNoticeAfterMs: number;

  // how many pages of failed fills nixie keeps
  readonly failedPagesKept: number;
}

export type TapKeyRun =
  | { readonly kind: 'ran' }

  // The key opens nothing of that lock, or its passkey has ended. The work did not run.
  | { readonly kind: 'refused' };

// Does the call's work, given what to tell of the action that it starts. Its answer says whether the
// call newly did what you asked.
type TapWork = (noteAction: (actionID: ActionID) => void) => Promise<boolean>;

// The host's own read, which runs a port outside any action.
type ReadPorts = <T>(work: (wired: WiredRead) => Promise<T>) => Promise<T>;

// The PutTx of an action, as a port of the vault's own passes it on.
type Action = PutTx['action'];

export type Vault = ReturnType<typeof createVault<PageView>>;

// Your passwords and cards, what the assistant does with them, and the locks that only your passkey
// opens: their key pair, the copies of its private half, and the keys that taps bring.
export function createVault<View extends PageView>(options: VaultOptions<View>) {
  const kit = defineFeature<VaultTables>()({
    name: 'vault',

    // Only the vault decides when an entry goes, because its secrets and its sign-in go with it, and
    // when a part of a lock may go, or what is locked would open no more.
    subjects: {
      entry: { shortIDPrefix: 'acc', forget: 'never' },
      group: { shortIDPrefix: 'grp', forget: 'never' },
      lock: { shortIDPrefix: 'lck', forget: 'never' },
      page: { shortIDPrefix: 'svp', forget: 'plain' },
    },
    migrations: VAULT_MIGRATIONS,
    uses: {
      entries: secrets.sealable.use({
        type: 'entry',
        isRevealable: true,
        readRevealRefusal: (wired, ref) => readEntryRevealRefusal(wired, ref),
      }),
      files: files.use(),
      timers: timers.use<VaultScope>({ onDue: (tx, due) => writeEntryOverdue(tx, due.key) }),
    },
  });

  const readEntryRevealRefusal: WiredReadPort<[ref: string], string | null> = kit.readPort(
    (tx, ref: string) => readRevealRefusal(tx, options, ref),
  );

  const entries: Entries = kit.uses.entries;
  const keys = createTapKeys(() => options.clock.now());

  // Whether the key opens what the lock holds, for a passkey that has a copy.
  const readDoesOpen = kit.readPort(async (tx, passkeyID: string, key: ValueKey) => {
    const hasCopy = await readHasCopy(tx, passkeyID);

    return hasCopy ? entries.readDoesOpen(tx, key) : false;
  });

  // Whether nothing of the action may use its key any more.
  const readIsOver = kit.readPort((tx, actionID: ActionID, heldAtMs: number) =>
    readIsHeldBack(tx, options, actionID, { heldAtMs, isYoursNow: false }),
  );

  // Whether the action still goes on after the call that brought its key. A failed read counts as no,
  // so its key goes.
  const readIsWaiting = async (read: ReadPorts, actionID: ActionID): Promise<boolean> => {
    try {
      const isOver = await read((wired) => readIsOver(wired, actionID, options.clock.now()));

      return !isOver;
    } catch {
      return false;
    }
  };

  // The key that this action's tap brought for the lock. Throws when it brought none.
  const readActionKey = async (
    tx: LocksReadTx,
    action: Action,
    lockID: string,
  ): Promise<ValueKey> => {
    const key =
      action === undefined
        ? null
        : await readTapKey(tx, { keys, options, reader: 'apply' }, action.id, lockID);

    if (key === null) {
      throw new SecretRefusedError(
        'that secret is locked, and this action has no passkey tap to open it',
      );
    }

    return { keyID: lockID, key };
  };

  const readLockID = async (tx: LocksReadTx, ref: string): Promise<string | null> => {
    const all = await entries.listSealed(tx);

    return all.sealed.find((secret) => secret.ref === ref)?.keyID ?? null;
  };

  // An entry that nobody holds has no lock to share, and the caller would take the new one for locked.
  const refuseLockWith = async (tx: LocksReadTx, secret: PutSecret, lockWith: string) => {
    if (secret.ref !== undefined) {
      throw new SecretRefusedError('a secret that you change keeps its own lock, so give no other');
    }

    if (secret.make === 'key-pair') {
      throw new SecretRefusedError('a key pair can’t be locked, because nixie signs with it');
    }

    const lockID = await readLockID(tx, lockWith);

    // A lock shows that the secret is there. The list opens each of your secrets, so the action would
    // lose its result as soon as you change any of them.
    if (lockID !== null) {
      return;
    }

    const all = await entries.list(tx);

    if (!all.kept.some((kept) => kept.ref === lockWith)) {
      throw new SecretRefusedError('the vault keeps no secret whose lock that one could take');
    }
  };

  const putEntry = kit.port(
    async (tx, action: Action, secret: PutSecret, lockWith: string | undefined) => {
      if (lockWith !== undefined) {
        await refuseLockWith(tx, secret, lockWith);
      }

      const own = { wired: tx.wired, ...(action === undefined ? {} : { action }) };

      const changed =
        secret.value === undefined && secret.make === undefined ? undefined : secret.ref;

      const under = changed ?? lockWith;
      const lockID = under === undefined ? null : await readLockID(tx, under);

      if (lockID === null) {
        return entries.put(own, secret);
      }

      const key = await readActionKey(tx, action, lockID);
      const kept = await entries.put(own, secret, key);

      if (changed !== undefined) {
        tx.afterCommit(() => {
          keys.dropLock(lockID);
        });
      }

      return kept;
    },
  );

  const lockEntries = kit.port(async (tx, action: Action, refs: readonly string[]) => ({
    lockID: await writeLock(tx, { entries, options }, action, refs),
  }));

  const unlockEntry = kit.port(async (tx, action: Action, ref: string) => {
    const lockID = await readLockID(tx, ref);

    if (lockID === null) {
      throw new SecretRefusedError('that secret is not locked');
    }

    const key = await readActionKey(tx, action, lockID);

    await entries.unseal(tx, key);

    await writeIdleLockEnd(tx, entries, lockID);

    tx.afterCommit(() => {
      keys.dropLock(lockID);
    });
  });

  const removeEntry = kit.port(async (tx, ref: string, given?: RemoveOptions) => {
    const lockID = await readLockID(tx, ref);
    const isRemoved = await entries.remove(tx, ref, given);

    if (isRemoved && lockID !== null) {
      await writeIdleLockEnd(tx, entries, lockID);

      tx.afterCommit(() => {
        keys.dropLock(lockID);
      });
    }

    return isRemoved;
  });

  const keyHolder: KeyHolder = {
    feature: 'vault',
    howToOpen: 'It opens with a passkey.',
    readKey: kit.readPort((tx, asked) => readEntryKey(tx, { keys, options }, asked)),
    takeKey: (actionID, lockID) => {
      const isHeld = keys.findKey(actionID, lockID) !== null;

      keys.drop(actionID);

      return isHeld;
    },
    dropKeys: keys.clear,
  };

  // The vault's own secrets, each in its caller's transaction. A put with lockWith takes the lock of
  // the entry it names, while that one is locked. A key pair takes none.
  const kept = {
    put: <Secret extends PutSecret>(
      tx: PutTx,
      secret: Secret,
      lockWith?: Secret extends { readonly make: 'key-pair' } ? undefined : string,
    ): Promise<PutResult> => putEntry(tx.wired, tx.action, secret, lockWith),

    // Locks these under one new key, so nixie can't open them without your passkey. From this commit
    // nixie holds none of their values.
    lock: (tx: PutTx, refs: readonly string[]) => lockEntries(tx.wired, tx.action, refs),

    // Opens every secret under the lock of the one that ref names. It throws unless this action's
    // tap brought the key of that lock.
    unlock: (tx: PutTx, ref: string) => unlockEntry(tx.wired, tx.action, ref),
    remove: (tx: Pick<PutTx, 'wired'>, ref: string, given?: RemoveOptions) =>
      removeEntry(tx.wired, ref, given),
    list: entries.list,
    seal: entries.seal,
  };

  const plan = {
    secrets: { ...kept, listSealed: entries.listSealed },
    timers: kit.uses.timers,
    files: kit.uses.files,
    browser: options.browser,
    inputs: buildFillInputs(options.browser.viewType),
    isWider: options.isWider,
    readGetsMail: options.readGetsMail,
    readCanLock: async (tx: VaultReadTx) => {
      const view = await readLockView(tx, entries, options);

      return view !== null && view.copies.length > 0;
    },
    takesCards: options.takesCards,
    ownerName: options.ownerName,
    pendingNoticeAfterMs: options.pendingNoticeAfterMs,
  };

  return {
    feature: kit.feature({
      about: 'sign in to sites, sign up and change passwords, with no password ever shown to you.',
      operations: {
        'vault.list': buildListAccounts(kit, plan),
        'vault.inspect': buildInspect(kit, plan),
        'vault.sign-in': buildSignIn(kit, plan),
        'vault.sign-up': buildSignUp(kit, plan),
        'vault.change-password': buildChangePassword(kit, plan),
        'vault.add-site': buildAddSite(kit, plan),
        'vault.read-entries': buildReadEntries(kit, plan),
        'vault.add': buildAddEntry(kit, plan),
        'vault.edit': buildEditEntry(kit, plan),
        'vault.forget': buildForgetEntry(kit, { ...plan, clearSite: options.browser.clearSite }),
        'vault.lock': buildLockEntry(kit, plan),
        'vault.unlock': buildUnlockEntry(kit, plan),
        'vault.add-group': buildAddGroup(kit),
        'vault.remove-group': buildRemoveGroup(kit),
        'vault.set-default-group': buildSetDefaultGroup(kit),
        'vault.read-lock': buildReadLock(kit, entries, options),
        'vault.set-up-lock': buildSetUpLock(kit, entries, options),
        'vault.add-lock-copy': buildAddLockCopy(kit, options),
        'vault.replace-recovery-copy': buildReplaceRecoveryCopy(kit),
      },
      projections: [
        kit.projection(ENTRIES_PROJECTION),
        kit.projection(GROUPS_PROJECTION),
        kit.projection(PAGES_PROJECTION),
        kit.projection(LOCKS_PROJECTION),
      ],
      workers: [
        kit.worker({
          name: 'make-first-group',
          everyMs: MAKE_FIRST_GROUP_EVERY_MS,
          work: (context) =>
            context.write(async (tx) => {
              await writeFirstGroup(tx);
            }),
        }),
        kit.worker({
          name: 'drop-old-pages',
          everyMs: DROP_OLD_PAGES_EVERY_MS,
          wakesOn: { kinds: Object.values(PAGE_KINDS) },
          work: (context) => context.write((tx) => writeOldPagesEnd(tx, options.failedPagesKept)),
        }),

        // Drops a key at once on a pause or a stop, and when nobody asks for it in time.
        kit.worker({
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

        // Ends the copy of each passkey that ended while the vault was left out, then a pair without a
        // use, because you can't set up locks while one is there. It waits while nixie is held, so it takes nothing from a store that was restored
        // until you say that it goes on.
        kit.worker({
          name: 'end-idle-pair',
          everyMs: END_IDLE_PAIR_EVERY_MS,
          wakesOn: { forgets: true },
          work: (context) =>
            context.write(async (tx) => {
              await writeEndedCopies(tx, options);
              await writeIdlePairEnd(tx, entries);
            }),
        }),
      ],
    }),

    // For the secrets service alone.
    keyHolder,

    entries: kept,

    // The unfinished sign-ups that you were told of, for notifications.
    waiting: { wakesOn: [ENTRY_SUBJECT_TYPE], read: kit.readPort(readWaitingEntries) },

    // For a feature that pays with a card: what the card is, and its number, its expiry and its code,
    // still closed. A fill opens them at the shop that you approved.
    readCard: kit.readPort((tx, entryID: string) => readCard(tx, entries, entryID)),
    listCards: kit.readPort((tx) => listCards(tx, entries)),
    sealCard: (card: Pick<Card, 'refs'>): SealedCard => sealCard(entries, card),

    // What a new passkey needs to get its copy of the lock's key, or null while there is no key pair.
    // The copies are encrypted.
    readLockCopies: kit.readPort(async (tx) => {
      const view = await readLockView(tx, entries, options);

      return view === null ? null : { salt: view.salt, copies: view.copies };
    }),

    readNamedGroups: kit.readPort(readNamedGroups),

    // What the page needs for one act that opens a locked secret or changes the lock, or null.
    readLockNeeds: kit.readPort((tx, asked: AskedAct) =>
      readLockNeeds(tx, entries, options, asked),
    ),

    // Holds the key that a tap brought, for the action that the work starts or answers.
    runWithTapKey: async (
      read: ReadPorts,
      given: GivenTapKey,
      keyFor: KeyFor,
      work: TapWork,
    ): Promise<TapKeyRun> => {
      const key = parseBase64url(given.key);

      if (key?.length !== KEY_BYTES) {
        return { kind: 'refused' };
      }

      const doesOpen = await read((wired) =>
        readDoesOpen(wired, given.passkeyID, { keyID: given.keyID, key }),
      );

      if (!doesOpen) {
        key.fill(0);

        return { kind: 'refused' };
      }

      const waitingID = keyFor === 'this-call' ? null : keyFor.actionID;
      const hold = keys.hold({ lockID: given.keyID, passkeyID: given.passkeyID, key }, waitingID);
      let isNewAndDone = false;

      try {
        const noteAction = keyFor === 'this-call' ? hold.note : () => {};

        isNewAndDone = await work(noteAction);
      } finally {
        // From here on the key is for an action that waits, so a pause takes it.
        hold.endCall();

        const actionID = hold.getActionID();

        const isWaiting =
          isNewAndDone && actionID !== null ? await readIsWaiting(read, actionID) : false;

        if (!isWaiting) {
          hold.drop();
        }
      }

      return { kind: 'ran' };
    },

    // For the devices service, in the write that adds or ends a passkey.
    passkeyHooks: {
      onAdded: kit.port(async (tx, added: PasskeyAddition) => {
        const keyCopy = added.keyCopy;

        if (keyCopy === undefined || added.allowedBy === null) {
          return;
        }

        const hasCopy = await readHasCopy(tx, added.allowedBy);
        const hasPair = await readHasPair(tx, keyCopy.publicKeyDigest);

        if (hasCopy && hasPair) {
          await writeLockCopy(tx, { passkeyID: added.passkeyID, copy: keyCopy.copy });
        }
      }),

      onEnd: kit.port(async (tx, passkeyID: string) => {
        const copy = await tx.db
          .selectFrom('vault_lock_copies')
          .select('event_id')
          .where('passkey_id', '=', passkeyID)
          .executeTakeFirst();

        if (copy === undefined) {
          return;
        }

        await writeLockPartEnd(tx, 'vault_lock_copies', copy.event_id);
        await writeIdlePairEnd(tx, entries);

        tx.afterCommit(() => {
          keys.dropPasskey(passkeyID);
        });
      }),

      // What would stay locked if this passkey ended, in words. Empty when another one opens it too.
      readNeeds: kit.readPort(async (tx, passkeyID: string): Promise<readonly string[]> => {
        const view = await readLockView(tx, entries, options);

        if (view === null || view.locked === 0) {
          return [];
        }

        return view.copies.length !== 1 || view.copies[0]?.passkeyID !== passkeyID
          ? []
          : [view.locked === 1 ? '1 locked secret' : `${view.locked} locked secrets`];
      }),
    },

    // Whether an event's payload holds what opens a lock, for whoever copies the log. An event of an
    // entry or a group holds none.
    canHoldSecret: (event: Pick<EventEnvelope, 'kind'>): boolean => HOLDS_LOCK.has(event.kind),
  };
}
