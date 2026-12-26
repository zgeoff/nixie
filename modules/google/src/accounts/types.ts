import type { WriteTx } from '@heynixie/kernel';
import type { GoogleScope } from '../types.ts';
import type { AccountNews } from './make-account-news.ts';

export interface NewsTimer {
  readonly key: string;
  readonly dueAtMs: number;
  readonly accountID: string;
}

// What the feature tells the thread in news, and when it looks again.
export interface NewsDesk {
  // key names the moment, so the same news never comes twice.
  readonly tell: (tx: WriteTx<GoogleScope>, key: string, news: AccountNews) => Promise<void>;
  readonly setTimer: (tx: WriteTx<GoogleScope>, timer: NewsTimer) => Promise<void>;
  readonly cancelTimer: (tx: WriteTx<GoogleScope>, key: string) => Promise<void>;
}

// What is known of each account since nixie started, by its ID.
export interface AccountMemory {
  readonly lastWorkedAtMs: Map<string, number>;
  readonly retries: Map<string, AccountRetry>;

  // When nixie next looks for mail in each account.
  readonly polls: Map<string, AccountRetry>;

  // The accounts whose sign-in Google refused right after it renewed, until a worker writes it down,
  // each with the seq of that sign-in.
  readonly refused: Map<string, number>;

  // The short ID of each account that a worker saw fail, for the health of nixie, which reads no store.
  readonly shortIDs: Map<string, string>;
}

// What it takes to note that an account broke.
export interface BreakParts {
  // How long an account is broken before the news says so again.
  readonly breakNoticeMs: number;
  readonly desk: NewsDesk;
  readonly memory: Pick<AccountMemory, 'lastWorkedAtMs'>;
}

// When an account's turn comes again. One that Google's servers failed waits alone.
export interface AccountRetry {
  readonly signedInSeq: number;

  // How many times in a row it failed.
  readonly tries: number;
  readonly retryAtMs: number;
}
