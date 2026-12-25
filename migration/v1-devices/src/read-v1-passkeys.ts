import type { V1Source } from '@heynixie/v1-import/extension';
import type { V1Passkey } from './types.ts';

// Every passkey that v1 kept, live and revoked, in the order v1 lists them. Throws a TypeError for a
// value that its strict column can't hold, or that no passkey can work without.
export function readV1Passkeys(source: V1Source): readonly V1Passkey[] {
  const rows = source.all(
    `SELECT passkey_id, credential_id, public_key, origin, sign_count, backed_up, label,
      authorized_by, registered_at, last_used_at, revoked_at,
      (SELECT min(sequence) FROM records WHERE kind = 'passkey.registered'
        AND json_extract(payload, '$.passkeyID') = passkey_id) AS registered_sequence,
      (SELECT min(sequence) FROM records WHERE kind = 'passkey.revoked'
        AND json_extract(payload, '$.passkeyID') = passkey_id) AS revoked_sequence,
      (SELECT json_extract(payload, '$.revokedBy') FROM records WHERE kind = 'passkey.revoked'
        AND json_extract(payload, '$.passkeyID') = passkey_id ORDER BY sequence LIMIT 1) AS revoked_by
    FROM passkeys ORDER BY registered_at, rowid`,
  );

  return rows.map((row) => readPasskey(row));
}

function readPasskey(row: unknown): V1Passkey {
  const passkey: V1Passkey = {
    passkeyID: readText(row, 'passkey_id'),
    credentialID: readText(row, 'credential_id'),
    publicKey: readBytes(row, 'public_key'),
    origin: readText(row, 'origin'),
    signCount: readInteger(row, 'sign_count'),
    isBackedUp: readInteger(row, 'backed_up') === 1,
    label: readText(row, 'label'),
    authorizedBy: readText(row, 'authorized_by'),
    registeredAtMs: readInteger(row, 'registered_at'),
    lastUsedAtMs: readOptionalInteger(row, 'last_used_at'),
    revokedAtMs: readOptionalInteger(row, 'revoked_at'),
    registeredSequence: readOptionalInteger(row, 'registered_sequence'),
    revokedSequence: readOptionalInteger(row, 'revoked_sequence'),
    revokedBy: readValue(row, 'revoked_by') === null ? null : readText(row, 'revoked_by'),
  };

  if (passkey.revokedSequence !== null && passkey.revokedAtMs === null) {
    throw new TypeError(
      `v1 recorded that passkey ${passkey.passkeyID} ended, and lists it as live`,
    );
  }

  return passkey;
}

function readText(row: unknown, column: string): string {
  const value = readValue(row, column);

  if (typeof value !== 'string' || value === '') {
    throw new TypeError(`the v1 column ${column} holds no text`);
  }

  return value;
}

function readValue(row: unknown, column: string): unknown {
  if (typeof row !== 'object' || row === null || !(column in row)) {
    throw new TypeError(`a v1 row lacks the column ${column}`);
  }

  return Object.entries(row).find(([key]) => key === column)?.[1];
}

function readBytes(row: unknown, column: string): Uint8Array {
  const value = readValue(row, column);

  if (!(value instanceof Uint8Array) || value.length === 0) {
    throw new TypeError(`the v1 column ${column} holds no bytes`);
  }

  return value;
}

function readInteger(row: unknown, column: string): number {
  const value = readValue(row, column);
  const number = typeof value === 'bigint' ? Number(value) : value;

  if (typeof number !== 'number' || !Number.isSafeInteger(number)) {
    throw new TypeError(`the v1 column ${column} holds ${typeof value}, not a whole number`);
  }

  return number;
}

function readOptionalInteger(row: unknown, column: string): number | null {
  return readValue(row, column) === null ? null : readInteger(row, column);
}
