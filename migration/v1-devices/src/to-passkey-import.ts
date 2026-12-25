import type { PasskeyImport } from '@heynixie/devices/import';
import type { StagedStore } from '@heynixie/v1-import/extension';
import type { V1Passkey } from './types.ts';

// The passkey as devices takes it. It keeps its v1 ID, which each copy of the lock's key names, and
// the address it was made at. The person did everything in v1 but a removal from the host.
export function toPasskeyImport(
  passkey: V1Passkey,
  target: Pick<StagedStore, 'actors' | 'eventIDOf'>,
): PasskeyImport {
  const toEventID = (sequence: number | null) =>
    sequence === null ? null : target.eventIDOf(sequence);

  return {
    passkeyID: passkey.passkeyID,
    credentialID: passkey.credentialID,
    publicKey: passkey.publicKey,
    counter: passkey.signCount,
    origin: passkey.origin,
    label: passkey.label,
    isSynced: passkey.isBackedUp,
    allowedByPasskeyID: passkey.authorizedBy === 'code' ? null : passkey.authorizedBy,
    added: {
      atMs: passkey.registeredAtMs,
      actorID: target.actors.ownerID,
      sourceEventID: toEventID(passkey.registeredSequence),
    },
    lastUsedAtMs: passkey.lastUsedAtMs,
    ended:
      passkey.revokedAtMs === null
        ? null
        : {
            atMs: passkey.revokedAtMs,
            actorID:
              passkey.revokedBy === null || passkey.revokedBy === 'host'
                ? target.actors.systemID
                : target.actors.ownerID,
            sourceEventID: toEventID(passkey.revokedSequence),
          },
  };
}
