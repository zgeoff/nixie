import type { V1Source } from '@heynixie/v1-import/extension';
import { z } from 'zod';
import { buildJSONColumn } from './build-json-column.ts';
import type { ConnectionTable, TableRows, V1GoogleConnection, V1GoogleSource } from './types.ts';

const NO_ROWS: TableRows = { google: 0, other: 0 };
const tableRow = z.object({ name: z.string() });

// Reads v1's Google connections with their sealed values opened, and counts the rows of the tables
// that they share with what else v1 connected to. A v1 from before those tables reads as empty.
export async function readV1GoogleSource(source: V1Source): Promise<V1GoogleSource> {
  const tables = source
    .all("SELECT name FROM sqlite_master WHERE type = 'table'")
    .map((row) => tableRow.parse(row).name);

  if (!tables.includes('connections')) {
    return {
      connections: [],
      rows: { connections: NO_ROWS, connection_addresses: NO_ROWS, oauth_clients: NO_ROWS },
      headAtMs: source.head.recordedAtMs,
    };
  }

  return {
    connections: await readConnections(source),
    rows: {
      connections: readRowCount(source, 'connections'),
      connection_addresses: readRowCount(source, 'connection_addresses'),
      oauth_clients: readRowCount(source, 'oauth_clients'),
    },
    headAtMs: source.head.recordedAtMs,
  };
}

const sealedValue = z.instanceof(Uint8Array).nullable();
const scopeNames = z.array(z.string());
const missingReason = z.enum(['not_granted', 'api_disabled']);
const missingScopes = z.array(z.object({ scope: z.string(), reason: missingReason }));

const connectionRow = z.object({
  connection_id: z.string().min(1),
  short_id: z.string().min(1),
  key_id: z.string().min(1),
  account_sealed: sealedValue,
  token_key_id: z.string().nullable(),
  refresh_token_sealed: sealedValue,
  status: z.enum(['active', 'failing', 'needs_consent', 'forgotten']),
  status_since: z.int(),
  last_success_at: z.int().nullable(),
  binding: z.enum(['enabled', 'removing', 'removed']),
  created_at: z.int(),
  granted_scopes: buildJSONColumn(scopeNames),
  missing_scopes: buildJSONColumn(missingScopes),
  refresh_expires_at: z.int().nullable(),
  token_fingerprint: z.string().nullable(),
  turned_off_at: z.int().nullable(),
  provider_client_id: z.string().nullable(),
});

async function readConnections(source: V1Source): Promise<readonly V1GoogleConnection[]> {
  const rows = source
    .all(
      `SELECT connections.connection_id, connections.short_id, connections.key_id, account_sealed,
          token_key_id, refresh_token_sealed, status, status_since, last_success_at, binding,
          connections.created_at, granted_scopes, missing_scopes, refresh_expires_at,
          token_fingerprint, turned_off_at, provider_client_id
        FROM connections
        LEFT JOIN oauth_clients ON oauth_clients.oauth_client_id = connections.oauth_client_id
        WHERE connections.connector_id = 'google'
        ORDER BY connections.created_at, connections.connection_id`,
    )
    .map((row) => connectionRow.parse(row));

  const connections: V1GoogleConnection[] = [];

  for (const row of rows) {
    connections.push({
      connectionID: row.connection_id,
      shortID: row.short_id,
      status: row.status,
      statusSinceMs: row.status_since,
      lastWorkedAtMs: row.last_success_at,
      createdAtMs: row.created_at,
      isHeld: row.binding === 'enabled',
      isFinished: row.token_fingerprint !== null,
      offAtMs: row.turned_off_at,
      endsAtMs: row.refresh_expires_at,
      scopes: toGrantedScopes(row),
      clientID: row.provider_client_id,
      account: await readGoogleAccount(source, row),
      refreshToken: await readSealedText(source, {
        keyID: row.token_key_id,
        column: 'refresh_token_sealed',
        sealed: row.refresh_token_sealed,
      }),
    });
  }

  return connections;
}

type ConnectionRow = z.infer<typeof connectionRow>;

// v1 lists a permission whose API was off as missing, though you had granted it.
function toGrantedScopes(row: ConnectionRow): readonly string[] {
  const offered = row.missing_scopes.filter((missing) => missing.reason === 'api_disabled');

  return [...new Set([...row.granted_scopes, ...offered.map((missing) => missing.scope)])];
}

const accountValue = z.object({ sub: z.string().min(1), email: z.string().nullish() });
const accountText = buildJSONColumn(accountValue);

async function readGoogleAccount(
  source: V1Source,
  row: ConnectionRow,
): Promise<V1GoogleConnection['account']> {
  const text = await readSealedText(source, {
    keyID: row.key_id,
    column: 'account_sealed',
    sealed: row.account_sealed,
  });

  const parsed = accountText.safeParse(text);

  return parsed.success ? { googleID: parsed.data.sub, email: parsed.data.email ?? null } : null;
}

interface SealedColumn {
  readonly keyID: string | null;
  readonly column: string;
  readonly sealed: Uint8Array | null;
}

// v1 binds each value to its key, its table and its column.
async function readSealedText(source: V1Source, value: SealedColumn): Promise<string | null> {
  if (value.keyID === null || value.sealed === null) {
    return null;
  }

  const opened = await source.openSealed(
    value.keyID,
    value.sealed,
    `${value.keyID}:connections:${value.column}`,
  );

  return opened.kind === 'open' ? new TextDecoder().decode(opened.bytes) : null;
}

const COUNTS = {
  connections: `SELECT count(*) FILTER (WHERE connector_id = 'google') AS google,
    count(*) FILTER (WHERE connector_id <> 'google') AS other FROM connections`,

  // An address whose connection is gone counts as Google's.
  connection_addresses: `SELECT
    count(*) FILTER (WHERE coalesce(connector_id, 'google') = 'google') AS google,
    count(*) FILTER (WHERE connector_id <> 'google') AS other
    FROM connection_addresses LEFT JOIN connections
      ON connections.connection_id = connection_addresses.connection_id`,
  oauth_clients: `SELECT count(*) FILTER (WHERE connector_id = 'google') AS google,
    count(*) FILTER (WHERE connector_id <> 'google') AS other FROM oauth_clients`,
} as const satisfies Record<ConnectionTable, string>;

const countRow = z.object({ google: z.int(), other: z.int() });

function readRowCount(source: V1Source, table: ConnectionTable): TableRows {
  return countRow.parse(source.get(COUNTS[table]));
}
