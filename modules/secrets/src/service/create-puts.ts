import type { ActionID, WiredRead, WiredTx } from '@heynixie/kernel';
import type { ValueKey } from '../key-holder/types.ts';
import { createPassword } from '../made/create-password.ts';
import { isTooShortToScrub } from '../scrub/is-too-short-to-scrub.ts';
import { SecretRefusedError } from '../secret-refused-error.ts';
import type { SecretRef } from '../stored/types.ts';
import type { ChangedSecret, NewSecret, PutResult, PutSecret, PutTx } from './attach-use.ts';
import type { createValueWrites } from './create-value-writes.ts';
import { findCardPart } from './find-card-part.ts';
import { findSealRefusal } from './find-seal-refusal.ts';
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
    'add' | 'addKeyPair' | 'readIsKeyPair' | 'readKeyID' | 'write'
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
  // With a key it seals the value under it.
  readonly put: (holder: Holder, tx: PutTx, asked: PutSecret, key?: ValueKey) => Promise<PutResult>;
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

  // A card's code is scrubbed at any length.
  const readIsTooShort = async (
    holder: Holder,
    tx: PutTx,
    ref: SecretRef,
    value: string,
  ): Promise<boolean | null> => {
    const keyID = await plan.values.readKeyID(tx.wired, ref);
    const kept = await plan.readSites(tx.wired, ref);

    return keyID === null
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

  const addSecret = async (holder: Holder, tx: PutTx, asked: NewSecret, key?: ValueKey) => {
    if (asked.sites === undefined && holder.options.sites === undefined) {
      throw new SecretRefusedError(`say where this ${holder.options.type} may go`);
    }

    const value = asked.make === undefined ? asked.value : createPassword(asked.make);
    const sites = toOwnSites(asked);

    checkSeal(holder, key !== undefined, { kind: 'own', ...sites });

    const ref = await plan.values.add(tx.wired, holder.prefix, {
      value,
      label: asked.label,
      shortID: asked.shortID,
      key,
    });

    if (sites !== null) {
      await plan.writeSites(tx.wired, ref, sites);
    }

    await noteSignIn(holder, tx, ref, asked.signedInBy);

    await plan.readKeptIntoScrub(tx.wired, ref);

    const isTooShort = await readIsTooShort(holder, tx, ref, value);

    return { ref, isTooShortToScrub: isTooShort };
  };

  const writeSecret = async (holder: Holder, tx: PutTx, asked: ChangedSecret, key?: ValueKey) => {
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
      const keyID = await plan.values.readKeyID(tx.wired, ref);

      checkSeal(holder, keyID !== null, { kind: 'own', ...mergeOwnSites(kept, sites) });
    }

    await plan.values.write(tx.wired, ref, value, key);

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
    put: async (holder, tx, asked, key) => {
      if (asked.make === 'key-pair') {
        if (key !== undefined) {
          throw new SecretRefusedError('a key pair can’t be locked, because nixie signs with it');
        }

        const pair = await plan.values.addKeyPair(tx.wired, holder.prefix, asked);

        return { ...pair, isTooShortToScrub: false };
      }

      const put =
        asked.ref === undefined
          ? await addSecret(holder, tx, asked, key)
          : await writeSecret(holder, tx, asked, key);

      return { ...put, publicKey: null };
    },
  };
}

// Throws, before anything is written, for a sealed secret that would go where none can.
function checkSeal(holder: Holder, isSealed: boolean, own: SitesRead): void {
  const refusal = isSealed ? findSealRefusal(own, holder.options) : null;

  if (refusal !== null) {
    throw new SecretRefusedError(refusal);
  }
}
