import type { Clock, HealthCheck, HealthPort, WiredRead, WiredTx } from '@heynixie/kernel';
import type { z } from 'zod';
import type { createHealth } from './create-health.ts';
import type { healthReportSchema } from './health-report-schema.ts';

// A check that answers from what other work looked at.
export interface PartCheck extends HealthCheck {
  // Whether that work has ended its first look. Until then a part that its check finds ready shows as
  // not checked yet. Left out, the check looks for itself.
  readonly hasLooked?: () => boolean;

  // Set for the part that reports each worker that fails, keyed by the worker's name. It leaves out
  // the workers that another part explains.
  readonly reportsWorkers?: true;
}

export interface HealthOptions {
  // Each part's name is its own.
  readonly checks: readonly PartCheck[];

  // The host's own clock, which tells how old an answer is.
  readonly clock: Clock;

  // The page that an issue of each part opens, by the part's name. A part left out opens /health.
  readonly pages?: Readonly<Record<string, string>>;

  // Hears of each commit that opens, changes or closes an issue, so what reads what waits reads it
  // again.
  readonly onIssuesChanged?: (wired: WiredTx) => Promise<void>;

  // The page of a thread, which an issue about one opens in place of its part's.
  readonly readThreadLink?: (wired: WiredRead, threadID: string) => Promise<string>;
}

// The status of the whole of nixie, and each part in the order its check was given.
export type HealthReport = z.output<typeof healthReportSchema>;

export type Health = ReturnType<typeof createHealth>;

export type HealthStatus = ReturnType<HealthPort['readStatus']>;

interface IssuesTable {
  issue_id: string;
  part: string;
  issue_key: string;
  text: string;
  needs_user: 0 | 1;
  thread_id: string | null;
  opened_at_ms: number;
  reworded_at_ms: number | null;
}

export interface HealthTables {
  health_issues: IssuesTable;
}

export interface HealthScope {
  readonly name: 'health';
  readonly tables: HealthTables;
  readonly subjects: 'health.issue';
}
