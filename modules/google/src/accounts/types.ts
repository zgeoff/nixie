// What is known of each account since nixie started, by its ID.
export interface AccountMemory {
  readonly lastWorkedAtMs: Map<string, number>;
  readonly retries: Map<string, AccountRetry>;

  // When nixie next looks for mail in each account.
  readonly polls: Map<string, AccountRetry>;

  // The accounts whose sign-in Google refused right after it renewed, until a worker writes it down,
  // each with the seq of that sign-in.
  readonly refused: Map<string, number>;
}

// What it takes to note that an account broke.
export interface BreakParts {
  readonly memory: Pick<AccountMemory, 'lastWorkedAtMs'>;
}

// When an account's turn comes again. One that Google's servers failed waits alone.
export interface AccountRetry {
  readonly signedInSeq: number;

  // How many times in a row it failed.
  readonly tries: number;
  readonly retryAtMs: number;
}
