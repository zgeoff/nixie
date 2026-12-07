import type { RevokeGuard, VaultLockReader } from '@heynixie/api';
import type { VaultWriteRequest } from '@heynixie/contract';
import type { ErasureHandle } from '@heynixie/log/erasure';
import type { WriteGuard } from '@heynixie/log/records';
import type { FreshTapCheck } from '@heynixie/proposals';
import { createVaultBackend } from './backend/create-vault-backend';
import { readVaultDigest } from './binding/read-vault-digest';
import { parseMonthlyBudget } from './card/parse-monthly-budget';
import type { VaultCardHooks } from './card/types';
import type { CardAddRequest } from './card/write-card-add';
import { writeCardAdd } from './card/write-card-add';
import { writeFillDump } from './dump/write-fill-dump';
import { writeFillFailure } from './dump/write-fill-failure';
import type { EntryFillRequest } from './entry/fill-entry';
import { fillEntry } from './entry/fill-entry';
import { forgetEntry } from './entry/forget-entry';
import { makeSignUpGroupGuard } from './entry/make-sign-up-group-guard';
import { makeVersionGuard } from './entry/make-version-guard';
import { parseOrigins } from './entry/parse-origins';
import { readEntries } from './entry/read-entries';
import { readEntryFacts } from './entry/read-entry-facts';
import { readEntryLabel } from './entry/read-entry-label';
import { readSignUpGroup } from './entry/read-sign-up-group';
import { removeEntry } from './entry/remove-entry';
import type { VaultCredentials } from './entry/reveal-entry';
import { revealEntry } from './entry/reveal-entry';
import { writeEntryAdd } from './entry/write-entry-add';
import { writeEntryReady } from './entry/write-entry-ready';
import { writeEntryUpdate } from './entry/write-entry-update';
import { writeOriginAdd } from './entry/write-origin-add';
import type { VaultErasureRequest } from './erasure/start-vault-erasure';
import { readGroupShortIDs } from './group/read-group-short-ids';
import { readGroups } from './group/read-groups';
import { writeDefaultGroup } from './group/write-default-group';
import { writeGroupAdd } from './group/write-group-add';
import { writeGroupDefault } from './group/write-group-default';
import { writeGroupRemove } from './group/write-group-remove';
import { createVaultGuard } from './guard/create-vault-guard';
import { makeSecretHolderReader } from './guard/make-secret-holder-reader';
import { createFreshTapCheck } from './lock/create-fresh-tap-check';
import { createHeldTaps } from './lock/create-held-taps';
import { createOpenKeys } from './lock/create-open-keys';
import { makeRevokeGuard } from './lock/make-revoke-guard';
import { readEntryChallenge } from './lock/read-entry-challenge';
import { readHeldSecrets } from './lock/read-held-secrets';
import type { OpeningRefusal, OpeningRequest, RefusedState } from './lock/read-key-refusal';
import { readKeyRefusal } from './lock/read-key-refusal';
import { readLastDestroyedSequence } from './lock/read-last-destroyed-sequence';
import { readLockChallenge } from './lock/read-lock-challenge';
import { readPRFSalt } from './lock/read-prf-salt';
import { readWantedTap } from './lock/read-wanted-tap';
import { writeEntryLock } from './lock/write-entry-lock';
import { writeEntryUnlock } from './lock/write-entry-unlock';
import { writeKeysDestroyed } from './lock/write-keys-destroyed';
import { writeLockPasskeyAdd } from './lock/write-lock-passkey-add';
import { writePasskeySetup } from './lock/write-passkey-setup';
import { writeRecoveryCopy } from './lock/write-recovery-copy';
import { writeVaultSalt } from './lock/write-vault-salt';
import { sweepVaultKeys } from './seal/sweep-vault-keys';
import { readEntryByAccount } from './store/read-entry-by-account';
import { readEntryByID } from './store/read-entry-by-id';
import { readUnsettledCount } from './sweep/read-unsettled-count';
import { writePendingNotices } from './sweep/write-pending-notices';
import type { VaultContext, VaultRowReader } from './types';

// What the vault's procedures and the server use: the calls of the user, the backend that the
// credential store reads, and the binder of a passkey tap.
export interface VaultService {
  readonly context: VaultContext;
  readonly backend: ReturnType<typeof createVaultBackend>;

  // writes the deployment's first group, once the definitions snapshot that a record needs exists
  readonly writeDefaultGroup: () => Promise<void>;

  // removes the keys that a write that stopped left behind; run it before any write starts
  readonly sweepKeys: () => Promise<readonly string[]>;
  readonly bind: (request: VaultWriteRequest) => Promise<string>;
  readonly readEntries: () => ReturnType<typeof readEntries>;
  readonly readGroups: () => ReturnType<typeof readGroups>;

  // the short ID of each named group, which a rule stores in place of the name
  readonly readGroupShortIDs: typeof readGroupShortIDs;
  readonly addEntry: (
    request: Parameters<typeof writeEntryAdd>[1],
  ) => ReturnType<typeof writeEntryAdd>;
  readonly addCard: (request: CardAddRequest) => ReturnType<typeof writeCardAdd>;
  readonly updateEntry: (
    request: Omit<Parameters<typeof writeEntryUpdate>[1], 'monthlyBudget' | 'takeKey'> & {
      // a card's new monthly limit in dollars, as text
      readonly monthlyBudget?: string;

      // the entry's secret key that the running attempt holds, which seals a new secret only while
      // the attempt still holds it inside its limit
      readonly key?: CryptoKey;
    },
  ) => Promise<
    | Awaited<ReturnType<typeof writeEntryUpdate>>
    | { readonly kind: 'wallet_off' }
    | { readonly kind: 'bad_budget' }
  >;

  // Gives the vault what a card entry needs, and takes it back with null. Until the wallet binds
  // them, the vault adds no card and refuses every card call but a list.
  readonly bindCards: (hooks: VaultCardHooks | null) => void;
  readonly isCardsOn: () => boolean;

  // the monthly limit of each card in USD micros by its account, or null while the wallet is off
  readonly readMonthlyBudgets: () => Promise<ReadonlyMap<string, number> | null>;
  readonly forgetEntry: (account: string, guard: WriteGuard) => ReturnType<typeof forgetEntry>;
  readonly revealEntry: (
    request: Parameters<typeof revealEntry>[3],
  ) => ReturnType<typeof revealEntry>;

  // why a call that opens a locked entry's key goes no further, read in the transaction of the
  // call's passkey check: the entry is in a state the call refuses, or what the call brings does
  // not open the entry's key; null when the call goes ahead
  readonly readKeyRefusal: <Refused extends RefusedState>(
    tx: VaultRowReader,
    request: OpeningRequest<Refused>,
  ) => Promise<OpeningRefusal<Refused> | null>;

  // locks an entry under the answering passkey's PRF output, unlocks it, and gives a second passkey a
  // copy; each result says what it changed
  readonly lockEntry: (
    request: Parameters<typeof writeEntryLock>[1],
  ) => ReturnType<typeof writeEntryLock>;
  readonly unlockEntry: (
    request: Parameters<typeof writeEntryUnlock>[1],
  ) => ReturnType<typeof writeEntryUnlock>;
  readonly addLockPasskey: (
    request: Parameters<typeof writeLockPasskeyAdd>[1],
  ) => ReturnType<typeof writeLockPasskeyAdd>;

  // stores a passkey's copy of the lock private key, with the public key and the recovery copy on
  // the setup that makes the lock key pair, and replaces the recovery copy
  readonly setUpPasskey: (
    request: Parameters<typeof writePasskeySetup>[1],
  ) => ReturnType<typeof writePasskeySetup>;
  readonly replaceRecoveryCopy: (
    request: Parameters<typeof writeRecoveryCopy>[1],
  ) => ReturnType<typeof writeRecoveryCopy>;

  // the check of a call that reads a locked secret, which the server adds to the list of fresh-tap
  // checks; it holds the key a tap opened for one attempt of one action
  readonly freshTap: FreshTapCheck;

  // Runs an attempt of an action inside the secret key that a tap held for it, when one is held. A
  // locked entry's secret reads only inside such a call.
  readonly holdTap: <Result>(actionID: string, run: () => Promise<Result>) => Promise<Result>;

  // the secret key that the running attempt holds open for the entry, or null
  readonly readHeldKey: (entryID: string) => CryptoKey | null;

  // Drops each held key whose action no longer waits for its attempt. The server runs it after each
  // commit, so a cancel, a lapse or a failed action leaves no key behind.
  readonly sweepTaps: () => Promise<void>;

  // What a passkey challenge returns for the vault: for a check on an entry, the PRF input and what
  // opens the key of an entry sealed to the lock public key, and the lock key pair for a check on it
  readonly lockReader: VaultLockReader;

  // keeps a passkey live while it holds the last copy of a locked entry, and removes its other copies
  readonly revokeGuard: RevokeGuard;

  // the sequence of the newest record that made a backup due, or null when no key was destroyed
  readonly readLastDestroyedSequence: () => Promise<number | null>;
  readonly addGroup: (
    request: Parameters<typeof writeGroupAdd>[1],
  ) => ReturnType<typeof writeGroupAdd>;
  readonly removeGroup: (
    request: Parameters<typeof writeGroupRemove>[1],
  ) => ReturnType<typeof writeGroupRemove>;
  readonly setDefaultGroup: (
    request: Parameters<typeof writeGroupDefault>[1],
  ) => ReturnType<typeof writeGroupDefault>;

  // what a tool call reads about an entry, with no secret; null for an account no entry holds
  readonly readEntryFacts: (account: string) => ReturnType<typeof readEntryFacts>;

  // the opened label of an entry, null once it is forgotten
  readonly readEntryLabel: (account: string) => ReturnType<typeof readEntryLabel>;

  // Hands an entry's secret to `hand` under the credential store's checks, and refuses with
  // CredentialRemovedError once the entry is forgotten. It hands nothing off once the entry's
  // version is not the expected one. The sign-in broker calls it.
  readonly fillEntry: <Result>(
    request: EntryFillRequest,
    hand: (secret: string) => Promise<Result> | Result,
  ) => ReturnType<typeof fillEntry<Result>>;
  readonly addOrigin: (
    request: Parameters<typeof writeOriginAdd>[1],
  ) => ReturnType<typeof writeOriginAdd>;

  // keeps each secret of the vault out of a result and out of a URL that leaves for another site
  readonly guard: ReturnType<typeof createVaultGuard>;

  // hands the service the runner's handle for an entry, once the runner exists
  readonly bindForget: (handle: ErasureHandle<VaultErasureRequest>) => void;

  // the group a sign-up lands in, or null when no group has the name it gives
  readonly readSignUpGroup: (name: string | undefined) => ReturnType<typeof readSignUpGroup>;

  // a write guard that passes only while the entry is still at the version the caller approved
  readonly makeVersionGuard: typeof makeVersionGuard;

  // a write guard that passes only while a sign-up still lands in the group the caller approved
  readonly makeSignUpGroupGuard: typeof makeSignUpGroupGuard;

  // turns a pending entry ready; false when the entry is not pending
  readonly readyEntry: (account: string) => ReturnType<typeof writeEntryReady>;

  // removes an entry that no site saw, such as the entry of a sign-up the guest refused before it
  // filled a field. It keeps the site's cookies, because the page may hold a session.
  readonly removeUnusedEntry: (account: string) => Promise<boolean>;

  // writes a notice record for each pending entry that waited past `pending_notice_after`
  readonly noticePending: () => ReturnType<typeof writePendingNotices>;

  // how many pending entries a notice counts with the other items that wait
  readonly readUnsettledCount: () => ReturnType<typeof readUnsettledCount>;

  // writes a page dump that no record owns, such as the dump of an `account.inspect`, and returns
  // its name
  readonly writeDump: (
    dump: Parameters<typeof writeFillDump>[1],
    secrets: Parameters<typeof writeFillDump>[2]['secrets'],
  ) => ReturnType<typeof writeFillDump>;

  // writes the `account.fill_failed` record and its dump, with the secrets dotted out of both
  readonly writeFillFailure: (
    failure: Parameters<typeof writeFillFailure>[1],
    secrets: Parameters<typeof writeFillFailure>[2],
  ) => ReturnType<typeof writeFillFailure>;

  // hands the service what clears a site's cookies and storage in the browser profile
  readonly bindSiteClear: (clear: (origins: readonly string[]) => Promise<void>) => void;

  // clears the cookies and storage of each origin of an entry, as part of its erasure; nothing for
  // an entry that removeUnusedEntry took
  readonly clearSite: (entryID: string) => Promise<void>;
}

export function createVaultService(context: VaultContext, store: VaultCredentials): VaultService {
  const bound: {
    handle: ErasureHandle<VaultErasureRequest> | null;
    clear: ((origins: readonly string[]) => Promise<void>) | null;
    cards: VaultCardHooks | null;
  } = { handle: null, clear: null, cards: null };

  const keptSites = new Set<string>();

  const openKeys = createOpenKeys(context.clock);
  const heldTaps = createHeldTaps(context.clock);
  const swept: { keyIDs: readonly string[] } = { keyIDs: [] };

  return {
    context,
    backend: createVaultBackend(context, openKeys),
    freshTap: createFreshTapCheck(context, heldTaps),
    holdTap: async (actionID, run) => {
      const tap = await readWantedTap(context, heldTaps, actionID);

      return tap === null
        ? run()
        : openKeys.hold({ entryID: tap.entryID, key: tap.key, expiresAtMs: tap.expiresAtMs }, run);
    },
    readHeldKey: (entryID) => openKeys.readKey(entryID),
    sweepTaps: async () => {
      for (const actionID of heldTaps.listConfirmed()) {
        await readWantedTap(context, heldTaps, actionID);
      }
    },

    // a key that a stopped write left was removed before the definitions that a record needs existed,
    // so the record that makes a backup due follows here
    writeDefaultGroup: async () => {
      await writeDefaultGroup(context);

      if (swept.keyIDs.length > 0) {
        const keyIDs = swept.keyIDs;

        swept.keyIDs = [];

        await writeKeysDestroyed(context, { entryID: null, cause: 'swept' }, keyIDs);
      }
    },
    sweepKeys: async () => {
      const keyIDs = await sweepVaultKeys(context);

      swept.keyIDs = [...swept.keyIDs, ...keyIDs];

      return keyIDs;
    },
    bind: (request) => readVaultDigest(context.bindingKey, request),
    readEntries: () => readEntries(context.log),
    readGroups: () => readGroups(context.log),
    readGroupShortIDs,
    addEntry: (request) => writeEntryAdd(context, request),
    addCard: async (request) => {
      const result = await writeCardAdd(context, bound.cards, request);

      if (result.kind === 'added') {
        await bound.cards?.refreshBudgets();
      }

      return result;
    },
    updateEntry: async (request) => {
      const { monthlyBudget, key, ...fields } = request;

      const rest =
        key === undefined ? fields : { ...fields, takeKey: () => openKeys.readLive(key) };

      if (monthlyBudget === undefined) {
        const updated = await writeEntryUpdate(context, rest);

        // the attempt that sealed a new secret under the key it holds has that text, so the guard
        // dots it out until the attempt ends
        if (updated.kind === 'updated' && key !== undefined && rest.password !== undefined) {
          openKeys.keepSecret(key, rest.password);
        }

        return updated;
      }

      const micros = parseMonthlyBudget(monthlyBudget);

      if (bound.cards === null) {
        return { kind: 'wallet_off' };
      }

      if (micros === null) {
        return { kind: 'bad_budget' };
      }

      const updated = await writeEntryUpdate(context, {
        ...rest,
        monthlyBudget: { micros, hooks: bound.cards },
      });

      if (updated.kind === 'updated') {
        await bound.cards.refreshBudgets();
      }

      return updated;
    },
    bindCards: (hooks) => {
      bound.cards = hooks;
    },
    isCardsOn: () => bound.cards !== null,
    readMonthlyBudgets: () =>
      bound.cards === null
        ? Promise.resolve(null)
        : bound.cards.readMonthlyBudgets(context.log.writer.db),
    forgetEntry: async (account, guard) => {
      const row = await readEntryByAccount(context.log.writer.db, account);

      // an attempt on the entry reads no more secret once its key is gone: the queued keys drop and
      // each running attempt loses its key, so none reads the secret again before the forget completes
      if (row !== undefined) {
        heldTaps.dropEntry(row.entry_id);
        openKeys.revokeEntry(row.entry_id);
      }

      const forgotten = await forgetEntry(context, bound.handle, account, guard);

      if (forgotten.kind === 'forgotten') {
        await bound.cards?.refreshBudgets();
      }

      return forgotten;
    },
    revealEntry: (request) => revealEntry(context, store, openKeys, request),
    readKeyRefusal: (tx, request) => readKeyRefusal(context, tx, request),
    lockEntry: (request) => writeEntryLock(context, request),
    unlockEntry: (request) => writeEntryUnlock(context, request),
    addLockPasskey: (request) => writeLockPasskeyAdd(context, request),
    setUpPasskey: (request) => writePasskeySetup(context, request),
    replaceRecoveryCopy: (request) => writeRecoveryCopy(context, request),
    lockReader: {
      readEntryChallenge: (account) => readEntryChallenge(context, account),
      readEntrySalt: (account) => readPRFSalt(context, account),
      writeVaultSalt: () => writeVaultSalt(context),
      readLockChallenge: () => readLockChallenge(context),
    },
    revokeGuard: makeRevokeGuard(context),
    readLastDestroyedSequence: () => readLastDestroyedSequence(context),
    addGroup: (request) => writeGroupAdd(context, request),
    removeGroup: (request) => writeGroupRemove(context, request),
    setDefaultGroup: (request) => writeGroupDefault(context, request),
    readEntryFacts: (account) => readEntryFacts(context.log.writer.db, account),
    readEntryLabel: (account) => readEntryLabel(context.log, account),
    fillEntry: (request, hand) => fillEntry(context, { store, openKeys }, request, hand),
    addOrigin: (request) => writeOriginAdd(context, request),
    guard: createVaultGuard(
      makeSecretHolderReader(context.log, () => readHeldSecrets(context, openKeys)),
    ),
    bindForget: (handle) => {
      bound.handle = handle;
    },
    readSignUpGroup: (name) => readSignUpGroup(context.log.writer.db, name),
    makeVersionGuard,
    makeSignUpGroupGuard,
    readyEntry: (account) => writeEntryReady(context, account),
    removeUnusedEntry: async (account) => {
      const row = await readEntryByAccount(context.log.writer.db, account);

      if (row !== undefined) {
        keptSites.add(row.entry_id);
      }

      return removeEntry(context, bound.handle, account);
    },
    noticePending: () => writePendingNotices(context),
    readUnsettledCount: () => readUnsettledCount(context.log.writer.db),
    writeDump: (dump, secrets) =>
      writeFillDump(context, dump, { name: crypto.randomUUID(), secrets }),
    writeFillFailure: (failure, secrets) => writeFillFailure(context, failure, secrets),
    bindSiteClear: (clear) => {
      bound.clear = clear;
    },
    clearSite: async (entryID) => {
      const row = await readEntryByID(context.log.writer.db, entryID);

      if (row === undefined || bound.clear === null || keptSites.has(entryID)) {
        return;
      }

      await bound.clear(parseOrigins(row.origins));
    },
  };
}
