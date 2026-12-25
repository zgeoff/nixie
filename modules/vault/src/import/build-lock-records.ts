import type { ImportRecord } from '@heynixie/events/import';
import type { JsonObject } from '@heynixie/kernel';
import { SecretRefusedError, toPlainBase64url } from '@heynixie/secrets';
import { LOCK_KINDS, LOCK_SUBJECT_TYPE } from '../lock/constants.ts';
import { lockInputs } from '../lock/lock-inputs.ts';
import { pickImportedKey } from './pick-imported-key.ts';
import { pickImportedLock } from './pick-imported-lock.ts';
import type { LocksImport } from './types.ts';

interface LockRecords {
  readonly keyIDs: readonly string[];
  readonly records: readonly ImportRecord[];
}

// The events that a running vault writes as it sets up locks and locks each secret. It throws for the
// first secret that nothing could open here, and names it by its label. With nothing locked, no lock
// comes in. A passkey's copy that can't be read stays out, because the recovery code still opens.
export function buildLockRecords(given: LocksImport): LockRecords {
  const lock = pickImportedLock(given.lock);

  const buildRecord = (
    kind: string,
    id: string,
    clear: JsonObject,
    payload: JsonObject,
  ): ImportRecord => ({
    eventID: given.newID(),
    atMs: given.atMs,
    actorID: given.actorID,
    kind,
    subject: { type: LOCK_SUBJECT_TYPE, id },
    clear,
    content: { kind: 'present', payload },
  });

  const buildCopy = (passkeyID: string, text: string): readonly ImportRecord[] => {
    const copy = lockInputs.addCopy.shape.copy.safeParse(toPlainBase64url(text));

    return copy.success
      ? [buildRecord(LOCK_KINDS.copyAdded, given.newID(), { passkeyID }, { copy: copy.data })]
      : [];
  };

  const pair =
    lock.kind === 'closed' || given.keys.length === 0
      ? []
      : [
          buildRecord(
            LOCK_KINDS.setUp,
            given.newID(),
            { publicKeyDigest: lock.publicKey.digest },
            { publicKey: lock.publicKey.text, salt: lock.salt },
          ),
          buildRecord(
            LOCK_KINDS.recoveryCopySet,
            given.newID(),
            { version: 1 },
            { copy: lock.recoveryCopy },
          ),
          ...given.copies.flatMap((copy) => buildCopy(copy.passkeyID, copy.copy)),
        ];

  const made = given.keys.map((entry) => {
    const picked = pickImportedKey(entry.key, lock);

    if (picked.kind === 'closed') {
      throw new SecretRefusedError(
        `“${entry.label}” can’t come in, because ${picked.why}. Unlock it in the earlier nixie first.`,
      );
    }

    const lockID = given.newID();

    return {
      lockID,
      record: buildRecord(LOCK_KINDS.made, lockID, { lockID }, { sealedKey: picked.key }),
    };
  });

  return {
    keyIDs: made.map((entry) => entry.lockID),
    records: [...pair, ...made.map((entry) => entry.record)],
  };
}
