import type { EntryChangeReader } from '@heynixie/api';
import type { Clock } from '@heynixie/clock';
import type { makeActionScans } from '@heynixie/connectors/computer';
import type { CheckedTables } from '@heynixie/db/migration';
import type { GuardedValue } from '@heynixie/egress/credential';
import type { Definitions, Log } from '@heynixie/log/records';
import type { FillReport, PageDump } from '@heynixie/wire/computer';

interface WalletPurchaseTable {
  // the short ID that the model reads
  readonly purchase: string;
  readonly action_id: string;
  readonly attempt: number;
  readonly record_sequence: number;
  readonly recorded_at: number;
  readonly amount_micros: number;
  readonly currency: string;
  readonly page_total_micros: number | null;
  readonly charged_micros: number | null;
  readonly rate: string | null;
  readonly merchant: string;

  // paid, unconfirmed or not_charged
  readonly status: string;

  // rule, approval or lift, with the rule or approval that allowed it
  readonly allowed_by_kind: string;
  readonly allowed_by_ref: string | null;
  readonly allowed_by_revision: number | null;

  // conversation or task, with the task's ID; both null for a record written before the origin was kept
  readonly origin_kind: string | null;
  readonly origin_task: string | null;
  readonly card: string;
  readonly repeats: string | null;
  readonly cancelled_at: number | null;
  readonly updated_sequence: number;
}

export type WalletTables = CheckedTables<Readonly<{ wallet_purchases: WalletPurchaseTable }>>;

export interface CardListing {
  readonly account: string;
  readonly label: string | null;
  readonly group: string;
  readonly fingerprint: string | null;
  readonly isLocked: boolean;
}

export interface CardFacts {
  readonly entryID: string;
  readonly account: string;
  readonly kind: 'card' | 'password';
  readonly state: 'ready' | 'pending' | 'forgotten';
  readonly version: number;
  readonly groupShortID: string;
  readonly isLocked: boolean;
  readonly fingerprint: string | null;
}

type Scans = ReturnType<typeof makeActionScans>;

interface CardFill {
  readonly secret: { readonly number: string; readonly code: string; readonly expiry: string };
  readonly held: readonly GuardedValue[];
  readonly scans: Scans;
  readonly holdsKey: boolean;
}

interface FillRequest {
  readonly account: string;
  readonly entryID: string;
  readonly expectedVersion: number;
  readonly scans: Scans;
  readonly sender: { readonly top: string; readonly picked: () => readonly string[] };
}

interface FillFailure {
  readonly tool: string;
  readonly account: string;
  readonly origin: string | null;
  readonly outcome: string;
  readonly report: FillReport | null;
  readonly dump: PageDump | null;
}

export interface PaymentCards {
  readonly bindCards: (enabled: boolean) => void;
  readonly readEntries: () => Promise<readonly CardListing[]>;
  readonly readEntryFacts: (account: string) => Promise<CardFacts | null>;
  readonly probeCardChanged: EntryChangeReader;
  readonly readCardSummary: (
    log: Pick<Log, 'writer' | 'deploymentKey'>,
    account: string,
  ) => Promise<{
    readonly label: string | null;
    readonly group: string;
    readonly isForgotten: boolean;
  } | null>;
  readonly holdTap: <Result>(actionID: string, run: () => Promise<Result>) => Promise<Result>;
  readonly fillCard: <Result>(
    request: FillRequest,
    hand: (fill: CardFill) => Promise<Result>,
  ) => Promise<
    | { readonly kind: 'filled'; readonly result: Result }
    | { readonly kind: 'not_found' }
    | { readonly kind: 'changed' }
    | { readonly kind: 'locked' }
  >;
  readonly readScrubber: (extra: readonly GuardedValue[]) => Promise<(text: string) => string>;
  readonly writeFillFailure: (
    failure: FillFailure,
    extra: readonly GuardedValue[],
  ) => Promise<void>;
}

export interface WalletContext {
  readonly log: Log;
  readonly clock: Clock;
  readonly definitions: () => Definitions;
}
