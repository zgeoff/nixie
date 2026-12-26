import type { JsonObject, SubjectRef } from '@heynixie/events';
import type { ImportRecord } from '@heynixie/events/import';
import { buildKeptAccount } from '@heynixie/google/import';
import type { Mismatch, StagedStore } from '@heynixie/v1-import/extension';
import { z } from 'zod';
import { buildAccountRecords } from './build-account-records.ts';
import type { PlannedAccount } from './types.ts';

export interface StagedEvent {
  readonly kind: string;
  readonly atMs: number;
  readonly actorID: string;
  readonly subject: SubjectRef;
  readonly shortID: string | null;
  readonly clear: JsonObject;

  // null when it can't be read back
  readonly payload: JsonObject | null;
}

export interface StagedGoogle {
  // the events about Google accounts, oldest first
  readonly accounts: readonly StagedEvent[];

  // each stored secret of the staged store
  readonly secrets: readonly StagedEvent[];
}

const signedInClear = z.object({ signIn: z.string(), signInRef: z.string() });

// Compares each planned account, and its sign-in, with what the staged store holds. No mismatch says
// an address or a sign-in, only the account's short ID.
export function collectGoogleMismatches(
  accounts: readonly PlannedAccount[],
  staged: StagedGoogle,
  target: Pick<StagedStore, 'actors' | 'fingerprint'>,
): readonly Mismatch[] {
  const mismatches: Mismatch[] = [];
  const bySubject = Map.groupBy(staged.accounts, (event) => event.subject.id);

  for (const account of accounts) {
    const what = `Google account ${account.shortID}`;
    const events = bySubject.get(account.accountID) ?? [];
    const signedIn = signedInClear.safeParse(events[0]?.clear);

    if (!signedIn.success) {
      mismatches.push({ what, detail: 'the staged log holds no sign-in of it' });
      continue;
    }

    // The import made up both IDs, so they are taken as they stand.
    const wanted = buildAccountRecords(
      account,
      { signInRef: signedIn.data.signInRef, newID: () => signedIn.data.signIn },
      target,
    );

    const fields = collectDifferingFields(events, wanted);

    if (fields.length > 0) {
      mismatches.push({
        what,
        detail: `its staged events differ from v1 in ${fields.join(', ')}`,
      });
    }

    if (!isKept(account, staged.secrets, signedIn.data.signInRef)) {
      mismatches.push({ what, detail: 'its stored sign-in differs from v1' });
    }
  }

  const planned = new Set(accounts.map((account) => account.accountID));

  const unplanned = [...bySubject.keys()].filter((id) => !planned.has(id));

  if (unplanned.length > 0) {
    mismatches.push({
      what: 'Google accounts',
      detail: `the staged log holds ${String(unplanned.length)} accounts that v1 has not`,
    });
  }

  return mismatches;
}

const COMPARED_FIELDS = [
  'kind',
  'atMs',
  'actorID',
  'subject',
  'shortID',
  'clear',
  'payload',
] as const;

function collectDifferingFields(
  events: readonly StagedEvent[],
  wanted: readonly ImportRecord[],
): readonly string[] {
  if (events.length !== wanted.length) {
    return ['how many there are'];
  }

  const expected = wanted.map((record) => ({
    kind: record.kind,
    atMs: record.atMs,
    actorID: record.actorID,
    subject: record.subject,
    shortID: record.shortID ?? events[0]?.shortID ?? null,
    clear: record.clear ?? {},
    payload: record.content.kind === 'present' ? record.content.payload : null,
  }));

  return COMPARED_FIELDS.filter(
    (field) =>
      !Bun.deepEquals(
        events.map((event) => event[field]),
        expected.map((event) => event[field]),
      ),
  );
}

const storedClear = z.object({ secret: z.object({ ref: z.string() }) });
const storedPayload = z.object({ value: z.string(), label: z.string() });

function isKept(
  account: PlannedAccount,
  secrets: readonly StagedEvent[],
  signInRef: string,
): boolean {
  const wanted = buildKeptAccount(account);

  const stored = secrets.find((event) => {
    const clear = storedClear.safeParse(event.clear);

    return clear.success && clear.data.secret.ref === signInRef;
  });

  const payload = storedPayload.safeParse(stored?.payload);

  return (
    payload.success && payload.data.value === wanted.value && payload.data.label === wanted.label
  );
}
