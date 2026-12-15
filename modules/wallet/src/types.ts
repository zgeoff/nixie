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

export interface PaymentCard {
  readonly account: string;
  readonly label: string | null;
  readonly fingerprint: string | null;
  readonly group: string;
  readonly isLocked: boolean;
}

export interface EntryFacts {
  readonly entryID: string;
  readonly account: string;
  readonly version: number;
  readonly state: string;
  readonly kind: string;
  readonly fingerprint: string | null;
  readonly groupShortID: string;
  readonly isLocked: boolean;
}

interface CardSecret {
  readonly number: string;
  readonly expiry: string;
  readonly code: string;
}

type Scans = ReturnType<typeof makeActionScans>;

interface CardRequest {
  readonly account: string;
  readonly expectedVersion: number;
}

interface CardSender {
  readonly top: string;
  readonly picked: () => readonly string[];
}

interface CardFailure {
  readonly tool: string;
  readonly account: string;
  readonly origin: string | null;
  readonly outcome: string;
  readonly report: FillReport | null;
  readonly dump: PageDump | null;
}

export interface PaymentCards {
  readonly readSummary: ReadCardSummary;
  readonly probeEntryChanged: EntryChangeReader;
  readonly bindCards: (enabled: boolean) => void;
  readonly readCards: () => Promise<readonly PaymentCard[]>;
  readonly readEntryFacts: (account: string) => Promise<EntryFacts | null>;
  readonly holdTap: <Result>(actionID: string, run: () => Promise<Result>) => Promise<Result>;
  readonly probeHeldKey: (entryID: string) => boolean;
  readonly fillCard: <Result>(
    request: CardRequest,
    run: (card: CardSecret) => Promise<Result>,
  ) => Promise<
    | { readonly kind: 'filled'; readonly result: Result }
    | { readonly kind: 'changed' }
    | { readonly kind: 'locked' }
    | { readonly kind: 'not_found' }
  >;
  readonly buildHeldValues: (account: string, card: CardSecret) => readonly GuardedValue[];
  readonly buildScans: (scans: Scans, card: CardSecret, sender: CardSender) => Scans;
  readonly readScrubber: (extra: readonly GuardedValue[]) => Promise<(text: string) => string>;
  readonly writeFillFailure: (
    failure: CardFailure,
    extra: readonly GuardedValue[],
  ) => Promise<void>;
}

export type ReadCardSummary = (
  log: Pick<Log, 'deploymentKey' | 'writer'>,
  account: string,
) => Promise<{
  readonly label: string | null;
  readonly group: string;
  readonly isForgotten: boolean;
} | null>;

export interface WalletContext {
  readonly log: Log;
  readonly clock: Clock;
  readonly definitions: () => Definitions;
}
