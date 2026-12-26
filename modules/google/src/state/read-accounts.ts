import { field } from '@heynixie/kernel';
import type { ActionID, ReadTx } from '@heynixie/kernel';
import { toTagged } from '@zgeoff/std';
import { z } from 'zod';
import { ACCOUNT_KINDS, ACCOUNT_SUBJECT_TYPE } from '../constants.ts';
import type { Account, AccountRow, GoogleScope } from '../types.ts';
import { parseSignedInPayload } from './parse-signed-in-payload.ts';
import { permissionsSchema } from './permissions-schema.ts';
import { pickPermissions } from './pick-permissions.ts';

type AccountsRead = Pick<ReadTx<GoogleScope>, 'db' | 'nowMs' | 'readPayloads'>;

// Every account that you haven't forgotten, the first connected first. A damaged record throws, so
// nothing acts for an account that nixie can't name.
export async function readAccounts(tx: AccountsRead): Promise<readonly Account[]> {
  const rows = await tx.db
    .selectFrom('google_accounts')
    .selectAll()
    .where('event_id', 'is not', null)
    .orderBy('since_seq')
    .execute();

  const opened = await tx.readPayloads(rows.flatMap((row) => row.event_id ?? []));

  return rows.map((row) => {
    const payload = opened.get(row.event_id ?? '');

    if (payload?.kind !== 'present') {
      throw new Error(`nixie can't read the record of the Google account ${row.account_id}`);
    }

    const address = parseSignedInPayload(ACCOUNT_KINDS.signedIn, payload.payload).address;

    return toStanding(toAccount(row, address), tx.nowMs);
  });
}

// The end of a sign-in counts from its own time on, before a worker writes it down and though Google may
// go on renewing it.
function toStanding(account: Account, nowMs: number): Account {
  const endsAtMs = account.endsAtMs;

  return endsAtMs === null || endsAtMs > nowMs
    ? account
    : {
        ...account,
        state: 'ended',
        why: null,
        brokenSinceMs: Math.min(account.brokenSinceMs ?? endsAtMs, endsAtMs),
      };
}

const accountIDSchema = field.id(ACCOUNT_SUBJECT_TYPE);
const scopesSchema = z.array(z.string());

function toAccount(row: AccountRow, address: string): Account {
  const checked = row.checked === null ? null : permissionsSchema.parse(JSON.parse(row.checked));
  const scopes = scopesSchema.parse(JSON.parse(row.scopes));

  return {
    accountID: accountIDSchema.parse(row.account_id),
    address,
    signInRef: row.sign_in_ref,
    signedInBy: row.action_id === null ? null : toTagged<ActionID>(row.action_id),
    signedInSeq: row.signed_in_seq,
    sinceSeq: row.since_seq,
    connectedAtMs: row.connected_at_ms,
    isOn: row.is_off === 0,
    state: row.state,
    why: row.why,
    brokenSinceMs: row.broken_since_ms,
    failedCalls: row.failed_calls,
    lastWorkedAtMs: row.last_worked_at_ms,
    endsAtMs: row.ends_at_ms,
    scopes,
    permissions: pickPermissions(scopes, checked),
    checkedAtMs: row.checked_at_ms,
  };
}
