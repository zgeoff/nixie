import type { ActionID, WiredRead, WriteTx } from '@heynixie/kernel';
import { isTyped } from '../binding/is-typed.ts';
import { sealLockedValue } from '../lock/cipher/seal-locked-value.ts';
import type { Locks } from '../lock/create-locks.ts';
import type { LocksKit, Stored } from '../lock/types.ts';
import { writeIdleLockEnd } from '../lock/write-idle-lock-end.ts';
import { writeLock } from '../lock/write-lock.ts';
import { writeUnlock } from '../lock/write-unlock.ts';
import { createKeyPair } from '../made/create-key-pair.ts';
import { signBytes } from '../made/sign-bytes.ts';
import { SecretRefusedError } from '../secret-refused-error.ts';
import type { ServiceScope } from '../sign-in/sign-ins-plan.ts';
import type { SecretRef } from '../stored/types.ts';
import type { SecretScrub, Sites } from '../types.ts';
import { readAllOwnSites, readOwnSites } from './own-sites.ts';
import type { SitesRead } from './own-sites.ts';
import type { Running } from './service-parts.ts';

export interface ValueWritesPlan {
  readonly kit: LocksKit;
  readonly stored: Stored;
  readonly scrub: Pick<SecretScrub, 'remove'>;
  readonly locks: Pick<Locks, 'dropLock' | 'readKey'>;
  readonly getRunning: () => Running;

  // Where a secret may go, from its own sites or its holder's.
  readonly findSites: (ref: SecretRef, own: SitesRead) => Sites | null;

  // Adds the kept value to the scrub as a start would.
  readonly readKeptIntoScrub: (wired: WiredRead, ref: SecretRef) => Promise<void>;
}

interface NewValue {
  readonly value: string;
  readonly label: string;
  readonly shortID?: string | null | undefined;

  // The secret whose lock it takes, and the action whose tap brought that lock's key.
  readonly lockWith?: SecretRef | undefined;
  readonly actionID?: ActionID | undefined;
}

interface KeyPairLabel {
  readonly label: string;
  readonly shortID?: string | null | undefined;
}

// Everything that keeps, changes, locks, opens or removes a value, each in its caller's transaction.
export function createValueWrites(plan: ValueWritesPlan) {
  const kit = plan.kit;
  const stored = plan.stored;
  const locks = plan.locks;
  const getRunning = plan.getRunning;

  // Takes each value off the scrub's list once the write commits, but for one that nixie still holds
  // elsewhere.
  const unscrub = async (tx: WriteTx<ServiceScope>, values: readonly string[]): Promise<void> => {
    const kept = await stored.readValues(tx);
    const sites = await readAllOwnSites(tx);

    const known = new Set([
      ...kept,
      ...[...sites.values()].map((own) =>
        own.kind === 'own' ? own.signIn?.clientSecret : undefined,
      ),
    ]);

    tx.afterCommit(() => {
      for (const value of values) {
        if (!known.has(value)) {
          plan.scrub.remove(value);
        }
      }
    });
  };

  const lockSecrets = kit.port(async (tx, refs: readonly SecretRef[]) => {
    if (refs.length === 0) {
      throw new SecretRefusedError('name at least one secret to lock');
    }

    const secrets: { ref: SecretRef; value: string }[] = [];

    for (const ref of refs) {
      const own = await readOwnSites(tx, ref);

      const sites = plan.findSites(ref, own);

      if (sites === null || !isTyped(sites)) {
        throw new SecretRefusedError('only a secret that nixie types into a page can be locked');
      }

      // A lock opens for your own tap alone, and a sign-in renews with nobody there.
      if (own.kind === 'own' && own.signIn !== undefined) {
        throw new SecretRefusedError('a secret that comes from a sign-in can’t be locked');
      }

      const read = await stored.readValue(tx, ref);

      if (read.kind === 'missing') {
        throw new SecretRefusedError('that secret is gone', { why: 'missing' });
      }

      if (read.kind === 'locked') {
        throw new SecretRefusedError('that secret is locked already');
      }

      if (read.kind === 'key-pair') {
        throw new SecretRefusedError('a key pair can’t be locked, because nixie signs with it');
      }

      secrets.push({ ref, value: read.value });
    }

    const lockID = await writeLock(tx, stored, secrets);

    await unscrub(
      tx,
      secrets.map((secret) => secret.value),
    );

    tx.afterCommit(() => {
      for (const ref of refs) {
        getRunning().door.cut(ref);
      }
    });

    return { lockID };
  });

  const unlockSecrets = kit.port(async (tx, ref: SecretRef, actionID: ActionID | undefined) => {
    const lockID = await stored.readLockID(tx, ref);

    if (lockID === null) {
      throw new SecretRefusedError('that secret is not locked');
    }

    const key = await locks.readKey(tx, actionID, lockID);
    const refs = await writeUnlock(tx, stored, { lockID, key });

    for (const opened of refs) {
      await plan.readKeptIntoScrub(tx.wired, opened);
    }

    tx.afterCommit(() => {
      locks.dropLock(lockID);
    });
  });

  const readLockID = kit.readPort((tx, ref: SecretRef) => stored.readLockID(tx, ref));

  const addKeyPair = kit.port(async (tx, prefix: string, given: KeyPairLabel) => {
    const pair = createKeyPair();

    const ref = await stored.createKeyPair(tx, pair.privateKey, {
      label: given.label,
      shortID: given.shortID,
      prefix,
    });

    return { ref, publicKey: pair.publicKey };
  });

  const readIsKeyPair = kit.readPort(async (tx, ref: SecretRef) => {
    const key = await stored.readSigningKey(tx, ref);

    return key !== null;
  });

  // Reads the key and signs in one transaction, so a removal comes before the signature or after it.
  const readSignature = kit.readPort(async (tx, ref: SecretRef, bytes: Uint8Array) => {
    const key = await stored.readSigningKey(tx, ref);

    if (key === null) {
      throw new SecretRefusedError('there is no key pair to sign with', { why: 'missing' });
    }

    return signBytes(key, bytes);
  });

  const add = kit.port(async (tx, prefix: string, given: NewValue) => {
    const meta = { label: given.label, shortID: given.shortID, prefix };

    const lockID =
      given.lockWith === undefined ? null : await stored.readLockID(tx, given.lockWith);

    if (lockID === null) {
      const head = await stored.create(tx, given.value, meta);

      return head.ref;
    }

    const key = await locks.readKey(tx, given.actionID, lockID);

    return stored.createLocked(tx, lockID, meta, (ref) => sealLockedValue(key, ref, given.value));
  });

  const writeValue = kit.port(
    async (tx, ref: SecretRef, value: string | undefined, actionID?: ActionID) => {
      const base = await stored.readKeptVersion(tx, ref);

      if (base === null) {
        throw new SecretRefusedError('that secret is gone', { why: 'missing' });
      }

      if (value !== undefined) {
        const lockID = await stored.readLockID(tx, ref);

        if (lockID === null) {
          await stored.replace(tx, ref, value, { base });
        } else {
          const key = await locks.readKey(tx, actionID, lockID);

          await stored.lock(tx, ref, lockID, sealLockedValue(key, ref, value));

          tx.afterCommit(() => {
            locks.dropLock(lockID);
          });
        }

        // A live token came from the value before.
        tx.afterCommit(() => {
          getRunning().door.cut(ref);
        });
      }
    },
  );

  const writeRemoval = kit.port(async (tx, ref: SecretRef) => {
    const lockID = await stored.readLockID(tx, ref);
    const withdrawn = await stored.withdraw(tx, ref);

    if (withdrawn.kind !== 'applied') {
      return false;
    }

    if (lockID !== null) {
      await writeIdleLockEnd(tx, lockID);
    }

    tx.afterCommit(() => {
      getRunning().door.cutRemoved(ref);

      if (lockID !== null) {
        locks.dropLock(lockID);
      }
    });

    return true;
  });

  return {
    readLockID,
    readIsKeyPair,
    readSignature,
    add,
    addKeyPair,
    write: writeValue,
    remove: writeRemoval,
    lock: lockSecrets,
    unlock: unlockSecrets,
  };
}
