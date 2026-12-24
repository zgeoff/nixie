import type { ActionID, WiredRead, WiredTx } from '@heynixie/kernel';
import { createPassword } from '../made/create-password.ts';
import { isTooShortToScrub } from '../scrub/is-too-short-to-scrub.ts';
import { SecretRefusedError } from '../secret-refused-error.ts';
import type { SecretRef } from '../stored/types.ts';
import type { ChangedSecret, NewSecret, PutResult, PutSecret, PutTx } from './attach-use.ts';
import type { createValueWrites } from './create-value-writes.ts';
import { findCardPart } from './find-card-part.ts';
import { findLockRefusal } from './find-lock-refusal.ts';
import { isNarrower } from './is-narrower.ts';
import { mergeOwnSites } from './merge-own-sites.ts';
import type { OwnSites, SitesRead } from './own-sites.ts';
import { parseOwnRef } from './parse-own-ref.ts';
import { pickSites } from './pick-sites.ts';
import { toOwnSites } from './to-own-sites.ts';
import type { Holder } from './types.ts';

interface PutsPlan {
  readonly values: Pick<
    ReturnType<typeof createValueWrites>,
    'add' | 'addKeyPair' | 'readIsKeyPair' | 'readLockID' | 'write'
  >;
  readonly writeSites: (wired: WiredTx, ref: SecretRef, given: OwnSites) => Promise<void>;
  readonly readSites: (wired: WiredRead, ref: SecretRef) => Promise<SitesRead>;
  readonly readKeptIntoScrub: (wired: WiredRead, ref: SecretRef) => Promise<void>;
  readonly findSignInAction: (wired: WiredRead, ref: SecretRef) => Promise<ActionID | null>;
  readonly noteSignInAction: (
    wired: WiredTx,
    ref: SecretRef,
    actionID: ActionID | null,
  ) => Promise<void>;
}

interface Puts {
  readonly put: (holder: Holder, tx: PutTx, asked: PutSecret) => Promise<PutResult>;
}

// Keeps or changes one secret of its holder, with where it may go, in the holder's transaction.
export function createPuts(plan: PutsPlan): Puts {
  // Whether the new sites only take some of the present ones away.
  const readIsNarrower = async (
    holder: Holder,
    tx: PutTx,
    ref: SecretRef,
    given: OwnSites,
  ): Promise<boolean> => {
    if (given.sites === undefined || given.signIn !== undefined) {
      return false;
    }

    const kept = await plan.readSites(tx.wired, ref);

    const before = pickSites(kept, holder.options.sites);

    return before !== null && isNarrower(given.sites, before);
  };

  // Throws, before anything is written, when the lock of the named secret would hold one that goes to
  // these sites and can't be locked.
  const checkLock = async (
    holder: Holder,
    tx: PutTx,
    lockedRef: SecretRef,
    own: SitesRead,
  ): Promise<void> => {
    const lockID = await plan.values.readLockID(tx.wired, lockedRef);

    const refusal = lockID === null ? null : findLockRefusal(own, holder.options);

    if (refusal !== null) {
      throw new SecretRefusedError(refusal);
    }
  };

  // A card's code is scrubbed at any length.
  const readIsTooShort = async (
    holder: Holder,
    tx: PutTx,
    ref: SecretRef,
    value: string,
  ): Promise<boolean | null> => {
    const lockID = await plan.values.readLockID(tx.wired, ref);
    const kept = await plan.readSites(tx.wired, ref);

    return lockID === null
      ? isTooShortToScrub(value, findCardPart(pickSites(kept, holder.options.sites)))
      : null;
  };

  const noteSignIn = async (
    holder: Holder,
    tx: PutTx,
    ref: SecretRef,
    signedInBy: ActionID | undefined,
  ): Promise<void> => {
    const present = signedInBy ?? tx.action?.id ?? null;

    const kept = await plan.readSites(tx.wired, ref);

    const signIn = (kept.kind === 'own' ? kept.signIn : undefined) ?? holder.options.signIn;

    const before = await plan.findSignInAction(tx.wired, ref);

    // What covered the sign-in before says nothing of this one.
    if (signIn !== undefined && present !== before) {
      await plan.noteSignInAction(tx.wired, ref, present);
    }
  };

  const addSecret = async (holder: Holder, tx: PutTx, asked: NewSecret) => {
    if (asked.sites === undefined && holder.options.sites === undefined) {
      throw new SecretRefusedError(`say where this ${holder.options.type} may go`);
    }

    const value = asked.make === undefined ? asked.value : createPassword(asked.make);
    const sites = toOwnSites(asked);
    const lockWith = asked.lockWith === undefined ? undefined : parseOwnRef(holder, asked.lockWith);

    if (lockWith !== undefined) {
      await checkLock(holder, tx, lockWith, { kind: 'own', ...sites });
    }

    const ref = await plan.values.add(tx.wired, holder.prefix, {
      value,
      label: asked.label,
      shortID: asked.shortID,
      lockWith,
      actionID: tx.action?.id,
    });

    if (sites !== null) {
      await plan.writeSites(tx.wired, ref, sites);
    }

    await noteSignIn(holder, tx, ref, asked.signedInBy);

    await plan.readKeptIntoScrub(tx.wired, ref);

    const isTooShort = await readIsTooShort(holder, tx, ref, value);

    return { ref, isTooShortToScrub: isTooShort };
  };

  const writeSecret = async (holder: Holder, tx: PutTx, asked: ChangedSecret) => {
    const ref = parseOwnRef(holder, asked.ref);
    const value = asked.make === undefined ? asked.value : createPassword(asked.make);
    const sites = toOwnSites(asked);

    const isKeyPair = await plan.values.readIsKeyPair(tx.wired, ref);

    if (isKeyPair) {
      throw new SecretRefusedError(
        'a key pair never changes, so make a new one and remove this one',
      );
    }

    if (sites !== null && tx.action?.widensAccess !== true) {
      const isAllowed = await readIsNarrower(holder, tx, ref, sites);

      if (!isAllowed) {
        throw new SecretRefusedError(
          `an action that changes where a ${holder.options.type} may go says that it widens access`,
        );
      }
    }

    if (sites !== null) {
      const kept = await plan.readSites(tx.wired, ref);

      await checkLock(holder, tx, ref, { kind: 'own', ...mergeOwnSites(kept, sites) });
    }

    await plan.values.write(tx.wired, ref, value, tx.action?.id);

    if (sites !== null) {
      await plan.writeSites(tx.wired, ref, sites);
    }

    if (value !== undefined || sites?.signIn !== undefined) {
      await noteSignIn(holder, tx, ref, asked.signedInBy);
    }

    if (value !== undefined || sites?.sites !== undefined) {
      await plan.readKeptIntoScrub(tx.wired, ref);
    }

    return {
      ref,
      isTooShortToScrub: value === undefined ? false : await readIsTooShort(holder, tx, ref, value),
    };
  };

  return {
    put: async (holder, tx, asked) => {
      if (asked.make === 'key-pair') {
        const pair = await plan.values.addKeyPair(tx.wired, holder.prefix, asked);

        return { ...pair, isTooShortToScrub: false };
      }

      const put =
        asked.ref === undefined
          ? await addSecret(holder, tx, asked)
          : await writeSecret(holder, tx, asked);

      return { ...put, publicKey: null };
    },
  };
}
