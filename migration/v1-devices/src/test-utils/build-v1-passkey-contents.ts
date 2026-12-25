import type { V1TestSourceContents } from '@heynixie/v1-import/test-utils';
import { buildV1Record } from '@heynixie/v1-import/test-utils';
import type { V1Passkey } from '../types.ts';

const V1_PASSKEYS_TABLE = `create table passkeys (
  passkey_id text primary key, credential_id text not null unique, public_key blob not null,
  user_handle blob not null, rp_id text not null, origin text not null,
  sign_count integer not null, backup_eligible integer not null, backed_up integer not null,
  transports text not null check (json_valid(transports)), aaguid text not null,
  label text not null, registered_by text not null, authorized_by text not null,
  registered_at integer not null, last_used_at integer, revoked_at integer) strict`;

// The records and the passkeys table of v1 passkeys, as a synthetic v1 source holds them.
export function buildV1PasskeyContents(passkeys: readonly V1Passkey[]): V1TestSourceContents {
  return {
    records: passkeys
      .flatMap((passkey) => [
        ...(passkey.registeredSequence === null
          ? []
          : [
              buildV1Record({
                sequence: passkey.registeredSequence,
                recordedAtMs: passkey.registeredAtMs,
                kind: 'passkey.registered',
                thread: null,
                payload: JSON.stringify({
                  passkeyID: passkey.passkeyID,
                  registeredBy: 'identity-1',
                  authorizedBy: passkey.authorizedBy,
                }),
              }),
            ]),
        ...(passkey.revokedSequence === null
          ? []
          : [
              buildV1Record({
                sequence: passkey.revokedSequence,
                recordedAtMs: passkey.revokedAtMs ?? 0,
                kind: 'passkey.revoked',
                thread: null,
                payload: JSON.stringify({
                  passkeyID: passkey.passkeyID,
                  revokedBy: passkey.revokedBy,
                }),
              }),
            ]),
      ])
      .toSorted((left, right) => left.sequence - right.sequence),
    extraSQL: [V1_PASSKEYS_TABLE, ...passkeys.map((passkey) => buildInsert(passkey))],
  };
}

function buildInsert(passkey: V1Passkey): string {
  const isBackedUp = passkey.isBackedUp ? 1 : 0;

  const values = [
    toText(passkey.passkeyID),
    toText(passkey.credentialID),
    `x'${passkey.publicKey.toHex()}'`,
    "x'01'",
    toText(new URL(passkey.origin).hostname),
    toText(passkey.origin),
    passkey.signCount,
    isBackedUp,
    isBackedUp,
    "'[]'",
    "'00000000-0000-0000-0000-000000000000'",
    toText(passkey.label),
    "'identity-1'",
    toText(passkey.authorizedBy),
    passkey.registeredAtMs,
    passkey.lastUsedAtMs ?? 'null',
    passkey.revokedAtMs ?? 'null',
  ];

  return `insert into passkeys values (${values.join(', ')})`;
}

function toText(value: string): string {
  return `'${value.replaceAll("'", "''")}'`;
}
