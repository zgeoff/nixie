import { createV1Sealed } from '@heynixie/v1-import/test-utils';
import type { V1SourceOptions } from '@heynixie/v1-import/test-utils';

// One of v1's connections, with the defaults of a Google account that works.
export interface V1ConnectionSeed {
  readonly connectionID: string;
  readonly shortID: string;
  readonly connectorID?: string;

  // null leaves the value out, as v1 does once you forget the account
  readonly account?: { readonly sub: string; readonly email: string | null } | null;
  readonly refreshToken?: string | null;
  readonly status?: 'active' | 'failing' | 'needs_consent' | 'forgotten';
  readonly statusSinceMs?: number;
  readonly lastWorkedAtMs?: number;
  readonly binding?: 'enabled' | 'removing' | 'removed';
  readonly createdAtMs?: number;
  readonly grantedScopes?: string;
  readonly missingScopes?: string;
  readonly endsAtMs?: number;
  readonly isUnfinished?: boolean;
  readonly offAtMs?: number;

  // leaves the keys out of the key store, so neither value opens
  readonly isKeyLost?: boolean;
}

export interface V1GoogleSeeds {
  readonly deploymentKeyText: string;
  readonly connections: readonly V1ConnectionSeed[];

  // by connection ID, each address that an account had
  readonly addresses?: readonly string[];
  readonly clients?: readonly { readonly connectorID: string }[];
}

type V1GoogleContents = Required<Pick<V1SourceOptions, 'extraKeys' | 'extraSQL'>>;

// v1's three connection tables as its migrations left them, and the keys of the values sealed in them.
// The connections use the first client.
export async function createV1GoogleContents(seeds: V1GoogleSeeds): Promise<V1GoogleContents> {
  const extraKeys: { keyID: string; wrapped: Uint8Array }[] = [];

  const extraSQL = [
    `CREATE TABLE oauth_clients (oauth_client_id TEXT PRIMARY KEY,
      connector_id TEXT NOT NULL DEFAULT 'google', provider_client_id TEXT NOT NULL,
      key_id TEXT NOT NULL, secret_sealed BLOB, removal_counter INTEGER NOT NULL DEFAULT 0,
      created_at INTEGER NOT NULL, removed_at INTEGER, short_id TEXT, origin TEXT,
      redirect_uri TEXT, picker_key TEXT, project_number TEXT, secret_fingerprint TEXT) STRICT`,
    `CREATE TABLE connections (connection_id TEXT PRIMARY KEY, short_id TEXT NOT NULL UNIQUE,
      connector_id TEXT NOT NULL DEFAULT 'google', oauth_client_id TEXT NOT NULL,
      key_id TEXT NOT NULL, account_sealed BLOB, token_key_id TEXT, refresh_token_sealed BLOB,
      status TEXT NOT NULL, status_reason TEXT, status_since INTEGER NOT NULL,
      last_success_at INTEGER, failures INTEGER NOT NULL DEFAULT 0, retry_at INTEGER,
      binding TEXT NOT NULL DEFAULT 'enabled', removal_counter INTEGER NOT NULL DEFAULT 0,
      created_at INTEGER NOT NULL, label_sealed BLOB, granted_scopes TEXT NOT NULL DEFAULT '[]',
      missing_scopes TEXT NOT NULL DEFAULT '[]', refresh_expires_at INTEGER,
      token_fingerprint TEXT, turned_off_at INTEGER) STRICT`,
    `CREATE TABLE connection_addresses (address_ref TEXT PRIMARY KEY, connection_id TEXT NOT NULL,
      account_sealed BLOB NOT NULL, created_at INTEGER NOT NULL) STRICT`,
    ...(seeds.clients ?? [{ connectorID: 'google' }]).map((client, index) =>
      renderInsert('oauth_clients', {
        oauth_client_id: `client-${String(index)}`,
        connector_id: client.connectorID,
        provider_client_id: 'sprouts-1.apps.googleusercontent.com',
        key_id: 'client-key',
        created_at: 1000,
      }),
    ),
    ...(seeds.addresses ?? []).map((connectionID, index) =>
      renderInsert('connection_addresses', {
        address_ref: `address-${String(index)}`,
        connection_id: connectionID,
        account_sealed: new Uint8Array([1]),
        created_at: 1000,
      }),
    ),
  ];

  for (const seed of seeds.connections) {
    const accountKeyID = `account-key-${seed.connectionID}`;
    const tokenKeyID = `token-key-${seed.connectionID}`;

    const account =
      seed.account === null
        ? null
        : await createV1Sealed({
            deploymentKeyText: seeds.deploymentKeyText,
            keyID: accountKeyID,
            parts: [
              {
                text: JSON.stringify(
                  seed.account ?? { sub: '1001', email: 'robin@library.example' },
                ),
                additionalData: `${accountKeyID}:connections:account_sealed`,
              },
            ],
          });

    const token =
      seed.refreshToken === null
        ? null
        : await createV1Sealed({
            deploymentKeyText: seeds.deploymentKeyText,
            keyID: tokenKeyID,
            parts: [
              {
                text: seed.refreshToken ?? `refresh-radish-${seed.shortID}`,
                additionalData: `${tokenKeyID}:connections:refresh_token_sealed`,
              },
            ],
          });

    if (seed.isKeyLost !== true) {
      extraKeys.push(
        ...(account === null ? [] : [{ keyID: accountKeyID, wrapped: account.wrapped }]),
        ...(token === null ? [] : [{ keyID: tokenKeyID, wrapped: token.wrapped }]),
      );
    }

    extraSQL.push(
      renderInsert('connections', {
        connection_id: seed.connectionID,
        short_id: seed.shortID,
        connector_id: seed.connectorID ?? 'google',
        oauth_client_id: 'client-0',
        key_id: accountKeyID,
        account_sealed: account?.content ?? null,
        token_key_id: token === null ? null : tokenKeyID,
        refresh_token_sealed: token?.content ?? null,
        status: seed.status ?? 'active',
        status_since: seed.statusSinceMs ?? 2000,
        last_success_at: seed.lastWorkedAtMs ?? null,
        binding: seed.binding ?? 'enabled',
        created_at: seed.createdAtMs ?? 2000,
        granted_scopes: seed.grantedScopes ?? '["gmail.modify","drive"]',
        missing_scopes: seed.missingScopes ?? '[]',
        refresh_expires_at: seed.endsAtMs ?? null,
        token_fingerprint: seed.isUnfinished === true ? null : `fingerprint-${seed.shortID}`,
        turned_off_at: seed.offAtMs ?? null,
      }),
    );
  }

  return { extraKeys, extraSQL };
}

type SQLValue = Uint8Array | string | number | null;

function renderInsert(table: string, row: Readonly<Record<string, SQLValue>>): string {
  const values = Object.values(row).map((value) => renderValue(value));

  return `INSERT INTO ${table} (${Object.keys(row).join(', ')}) VALUES (${values.join(', ')})`;
}

function renderValue(value: SQLValue): string {
  if (value === null) {
    return 'NULL';
  }

  if (typeof value === 'number') {
    return String(value);
  }

  return typeof value === 'string'
    ? `'${value.replaceAll("'", "''")}'`
    : `x'${Buffer.from(value).toString('hex')}'`;
}
