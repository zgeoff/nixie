import type { EventLog } from '@heynixie/events';
import { importEvents } from '@heynixie/events/import';
import { ACCOUNT_SUBJECT_TYPE, buildKeptAccount } from '@heynixie/google/import';
import { secrets } from '@heynixie/secrets';
import type { ReadTransaction } from '@heynixie/storage';
import type {
  FeatureImporter,
  ImportReport,
  Mismatch,
  Refusal,
  StagedStore,
  V1Source,
} from '@heynixie/v1-import/extension';
import invariant from 'tiny-invariant';
import { z } from 'zod';
import { buildAccountRecords } from './build-account-records.ts';
import { collectGoogleMismatches } from './collect-google-mismatches.ts';
import type { StagedEvent, StagedGoogle } from './collect-google-mismatches.ts';
import { collectGooglePlan } from './collect-google-plan.ts';
import { CONNECTION_TABLES, GOOGLE_FEATURE } from './constants.ts';
import { readV1GoogleSource } from './read-v1-google-source.ts';
import type { GooglePlan } from './types.ts';

export interface V1GoogleOptions {
  // Called once in the run with the IDs of the accounts that came over and are on, so the tasks importer
  // gives a task no other.
  readonly onAccounts: (accountIDs: ReadonlySet<string>) => void;
}

// Imports the Google accounts that v1 was connected to, each with its sign-in, and leaves out the ones
// you forgot, never finished or can't be read. Every refusal comes from check, before any write.
export function v1Google(options: V1GoogleOptions): FeatureImporter {
  return {
    name: GOOGLE_FEATURE,
    tables: CONNECTION_TABLES,
    check: (source) => readRefusals(source),
    run: async (source, target) => {
      const plan = await readPlan(source);

      await writeAccounts(plan, source, target);

      const on = plan.accounts.filter((account) => account.offAtMs === null);

      options.onAccounts(new Set(on.map((account) => account.accountID)));

      return buildReport(plan);
    },
    verify: (source, target) => readMismatches(source, target),
  };
}

// A source that lacks a table or a column, or holds a value v1 never wrote, is damaged. The detail
// names the column at most, because a value could be somebody's address.
async function readRefusals(source: V1Source): Promise<readonly Refusal[]> {
  try {
    await readPlan(source);

    return [];
  } catch (error) {
    const found = pickDamage(error);

    if (found === null) {
      throw error;
    }

    return [
      {
        code: 'source-damaged',
        detail: `v1's Google accounts can't be read: ${found}. Restore the v1 data from a backup taken by v1, and import again.`,
      },
    ];
  }
}

async function readPlan(source: V1Source): Promise<GooglePlan> {
  const google = await readV1GoogleSource(source);

  return collectGooglePlan(google);
}

function pickDamage(error: unknown): string | null {
  if (error instanceof z.ZodError) {
    const columns = error.issues.map((issue) => issue.path.join('.'));

    return `a value that v1 never wrote is in ${columns.join(', ')}`;
  }

  return error instanceof Error && error.name === 'SQLiteError' ? error.message : null;
}

async function writeAccounts(
  plan: GooglePlan,
  source: V1Source,
  target: StagedStore,
): Promise<void> {
  // One write, so no sign-in is kept without its account.
  const result = await target.write(async (tx, log) => {
    const kept = await secrets.importKept(tx, log, {
      kept: plan.accounts.map((account) => buildKeptAccount(account)),
      actorID: target.actors.ownerID,
      atMs: source.head.recordedAtMs,
      newID: () => crypto.randomUUID(),
    });

    const records = plan.accounts.flatMap((account, index) => {
      const signInRef = kept.refs[index];

      invariant(signInRef !== undefined, 'each sign-in has a ref, in the order given');

      return buildAccountRecords(account, { signInRef, newID: () => crypto.randomUUID() }, target);
    });

    return importEvents(tx, log, records);
  });

  if (result.kind === 'refused') {
    throw new Error(
      `the event log refused an imported Google account (${result.reason}): ${result.detail}`,
    );
  }
}

function buildReport(plan: GooglePlan): ImportReport {
  return {
    counts: {
      'google.accounts': plan.accounts.length,
      'google.accountsOff': plan.accounts.filter((account) => account.offAtMs !== null).length,
    },
    accounted: Object.fromEntries(
      CONNECTION_TABLES.map((table) => [
        table,
        {
          kind: 'rows',
          imported: table === 'connections' ? plan.accounts.length : 0,
          skipped: plan.excluded
            .filter((entry) => entry.table === table)
            .reduce((sum, entry) => sum + entry.rows, 0),
          pending: 0,
          unrepresentable: 0,
        },
      ]),
    ),
    excluded: plan.excluded,
    byHand: plan.byHand,
  };
}

async function readMismatches(source: V1Source, target: StagedStore): Promise<readonly Mismatch[]> {
  const plan = await readPlan(source);
  const staged = await target.read((tx, log) => readStagedGoogle(tx, log));

  return collectGoogleMismatches(plan.accounts, staged, target);
}

const PAGE_SIZE = 1000;
const SECRET_STORED_KIND = 'secrets.secret-stored';

async function readStagedGoogle(tx: ReadTransaction, log: EventLog): Promise<StagedGoogle> {
  const accounts: StagedEvent[] = [];
  const stored: StagedEvent[] = [];
  let afterSeq = 0;

  for (;;) {
    const page = await log.read(tx, { afterSeq, limit: PAGE_SIZE });

    for (const event of page) {
      const isAccount = event.subject.type === ACCOUNT_SUBJECT_TYPE;

      if (isAccount || event.kind === SECRET_STORED_KIND) {
        const payload = await log.readPayload(tx, event.eventID);

        (isAccount ? accounts : stored).push({
          kind: event.kind,
          atMs: event.atMs,
          actorID: event.actorID,
          subject: event.subject,
          shortID: event.shortID,
          clear: event.clear,
          payload: payload.kind === 'present' ? payload.payload : null,
        });
      }
    }

    const last = page.at(-1);

    if (last === undefined) {
      return { accounts, secrets: stored };
    }

    afterSeq = last.seq;
  }
}
