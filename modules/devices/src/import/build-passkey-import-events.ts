import type { JsonObject } from '@heynixie/events';
import type { ImportRecord } from '@heynixie/events/import';
import { PASSKEY_SUBJECT_TYPE } from '../constants.ts';
import { parseDeviceEvent } from '../state/parse-device-event.ts';

// When something happened to a passkey, who did it, and the event of the earlier system's own record
// of it, or null when that system kept none.
export interface PasskeyImportMoment {
  readonly atMs: number;
  readonly actorID: string;
  readonly sourceEventID: string | null;
}

// One passkey that an earlier system stored for the same person.
export interface PasskeyImport {
  readonly passkeyID: string;
  readonly credentialID: string;

  // the COSE bytes that the authenticator gave
  readonly publicKey: Uint8Array;
  readonly counter: number;

  // the address the browser made it at, the only one it answers at
  readonly origin: string;
  readonly label: string;
  readonly isSynced: boolean;

  // The passkey whose tap allowed it, or null for a code from the host.
  readonly allowedByPasskeyID: string | null;
  readonly added: PasskeyImportMoment;
  readonly lastUsedAtMs: number | null;
  readonly ended: PasskeyImportMoment | null;
}

// The events that hold one imported passkey, each with a fresh event ID, for the event log's import
// to write in order.
export function buildPasskeyImportEvents(
  passkey: PasskeyImport,
  newID: () => string,
): readonly ImportRecord[] {
  const subject = { type: PASSKEY_SUBJECT_TYPE, id: passkey.passkeyID };

  const build = (kind: string, moment: PasskeyImportMoment, payload: JsonObject): ImportRecord => {
    // throws for a payload that no read of the passkey would take
    parseDeviceEvent(kind, payload);

    return {
      eventID: newID(),
      atMs: moment.atMs,
      actorID: moment.actorID,
      kind,
      subject,
      references:
        moment.sourceEventID === null
          ? []
          : [{ role: 'cause', target: { type: 'event', id: moment.sourceEventID } }],
      content: { kind: 'present', payload },
    };
  };

  const added = build('devices.passkey-added', passkey.added, {
    credentialID: passkey.credentialID,
    publicKey: passkey.publicKey.toBase64({ alphabet: 'base64url', omitPadding: true }),
    counter: passkey.counter,
    origin: passkey.origin,
    label: passkey.label,
    isSynced: passkey.isSynced,

    // No request here added it, so no request's digest can ever match.
    actionDigest: `imported/${passkey.passkeyID}`,
    allowedBy:
      passkey.allowedByPasskeyID === null
        ? { kind: 'host-code', codeID: `imported/${passkey.passkeyID}` }
        : { kind: 'passkey', passkeyID: passkey.allowedByPasskeyID },
  });

  const used =
    passkey.lastUsedAtMs === null
      ? []
      : [
          build(
            'devices.passkey-used',
            { atMs: passkey.lastUsedAtMs, actorID: passkey.added.actorID, sourceEventID: null },
            { counter: passkey.counter },
          ),
        ];

  const ended =
    passkey.ended === null
      ? []
      : [
          build('devices.passkey-ended', passkey.ended, {
            how: 'revoked',
            by: passkey.ended.actorID,
          }),
        ];

  return [added, ...used, ...ended];
}
