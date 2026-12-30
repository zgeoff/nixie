import type { WiredTx } from '@heynixie/kernel';
import type { readLegacyTaskHistory } from './read-legacy-task-history.ts';
import type { readLegacyTaskRecords } from './read-legacy-task-records.ts';

export type LegacyTask = Awaited<ReturnType<typeof readLegacyTaskRecords>>['records'][number];

export type LegacyHistory = Awaited<ReturnType<typeof readLegacyTaskHistory>>;

export type HistoryAuthor =
  | { readonly kind: 'user' }
  | { readonly kind: 'agent'; readonly agentID: string }
  | { readonly kind: 'feature'; readonly feature: 'tasks' };

export interface HistoryEntry {
  readonly eventID: string;
  readonly seq: number;
  readonly atMs: number;
  readonly field: 'brief' | 'text';
  readonly author: HistoryAuthor;
  readonly originInboxID: string | null;
}

export interface HistoryImport {
  readonly sourceKey: string;
  readonly titleEventID: string;
  readonly agentID: string;
  readonly model: string | null;
  readonly originalInboxID: string | null;
  readonly entries: readonly HistoryEntry[];
}

export interface ConvertedDestination {
  readonly inboxID: string;
  readonly threadID: string;
}

export interface HistoryIdentity {
  readonly agentID: string;
  readonly actorID: string;
  readonly userID: string;
}

export interface UpgradeHistoryPorts {
  readonly writeHistory: (wired: WiredTx, input: HistoryImport) => Promise<ConvertedDestination>;
  readonly pickPosition: (id: string) => { readonly atMs: number; readonly seq: number } | null;
}
