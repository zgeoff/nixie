import type {
  ConnectionTable,
  Excluded,
  GooglePlan,
  PlannedAccount,
  V1GoogleConnection,
  V1GoogleSource,
} from './types.ts';

const OTHER_REASON =
  'about an MCP server, and v2 has no importer for those yet. Keep the v1 source, so these rows import when it lands';

// Says which of v1's Google accounts come over, and why each other row doesn't. No reason names an
// account by more than its short ID.
export function collectGooglePlan(source: V1GoogleSource): GooglePlan {
  const accounts: PlannedAccount[] = [];
  const excluded: Excluded[] = [];

  for (const connection of source.connections) {
    const planned = pickAccount(connection, source.headAtMs);

    if (typeof planned === 'string') {
      excluded.push({
        table: 'connections',
        rows: 1,
        reason: `Google account ${connection.shortID}: ${planned}`,
      });
    } else {
      accounts.push(planned);
    }
  }

  const buildRows = (table: ConnectionTable, about: 'google' | 'other', reason: string) => {
    const rows = source.rows[table][about];

    return rows === 0 ? [] : [{ table, rows, reason }];
  };

  return {
    accounts,
    excluded: [
      ...excluded,
      ...buildRows(
        'connection_addresses',
        'google',
        'v2 keeps the latest address of a Google account with the account, and no earlier one',
      ),
      ...buildRows(
        'oauth_clients',
        'google',
        'you set your Google client in v2 yourself, with its secret',
      ),
      ...buildRows('connections', 'other', OTHER_REASON),
      ...buildRows('connection_addresses', 'other', OTHER_REASON),
      ...buildRows('oauth_clients', 'other', OTHER_REASON),
    ],
    byHand: buildSteps(accounts, source.rows.oauth_clients.google),
  };
}

const SCOPE_PREFIX = 'https://www.googleapis.com/auth/';

// The account as v2 keeps it, or why it doesn't come over.
function pickAccount(connection: V1GoogleConnection, headAtMs: number): PlannedAccount | string {
  if (connection.status === 'forgotten' || !connection.isHeld) {
    return 'you forgot it in v1';
  }

  if (!connection.isFinished) {
    return 'its sign-in was never finished in v1';
  }

  const account = connection.account;
  const email = account?.email ?? '';
  const clientID = connection.clientID;
  const refreshToken = connection.refreshToken ?? '';

  if (account === null || email === '' || clientID === null || refreshToken === '') {
    return "what v1 kept of it can't be read. Connect it again in v2";
  }

  return {
    accountID: connection.connectionID,
    shortID: connection.shortID,
    googleID: account.googleID,
    email,
    refreshToken,
    clientID,
    scopes: connection.scopes.map((scope) => `${SCOPE_PREFIX}${scope}`),
    signedInAtMs: connection.createdAtMs,
    endsAtMs: connection.endsAtMs,
    offAtMs: connection.offAtMs,

    // One that worked to the end stops with v1.
    endedAtMs: connection.status === 'active' ? headAtMs : connection.statusSinceMs,
    lastWorkedAtMs: connection.lastWorkedAtMs,
  };
}

function buildSteps(accounts: readonly PlannedAccount[], clientCount: number): readonly string[] {
  if (accounts.length === 0 && clientCount === 0) {
    return [];
  }

  const client = [
    "In Google's console, add https://<your nixie>/sign-in/return to the return addresses of your client.",
    "Set your Google client on nixie's Google page. The import never brings it over.",
  ];

  if (accounts.length === 0) {
    return client;
  }

  const names = accounts.map((account) => account.shortID).join(', ');

  return [
    ...client,
    `Then sign in again to each Google account that came over: ${names}. Until you do, nixie reads no mail, calendar or file of the account, and a tool that needs it says that the account needs a new sign-in. An account that was off in v1 stays off.`,
  ];
}
