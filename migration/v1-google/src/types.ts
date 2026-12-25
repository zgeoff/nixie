import type { CONNECTION_TABLES } from './constants.ts';

export type ConnectionTable = (typeof CONNECTION_TABLES)[number];

// One of v1's connections to a Google account.
export interface V1GoogleConnection {
  readonly connectionID: string;
  readonly shortID: string;

  // failing: its sign-in no longer renewed, and still might. needs_consent: only a new sign-in helped.
  readonly status: 'active' | 'failing' | 'needs_consent' | 'forgotten';
  readonly statusSinceMs: number;
  readonly lastWorkedAtMs: number | null;
  readonly createdAtMs: number;

  // whether v1 still held it, which it no longer did from the moment you forgot it
  readonly isHeld: boolean;

  // whether you finished its sign-in
  readonly isFinished: boolean;

  // when you turned it off, or null for one that is on
  readonly offAtMs: number | null;
  readonly endsAtMs: number | null;

  // the short name of each permission that you granted, also of one whose API was off
  readonly scopes: readonly string[];

  // the client that signed in to it, by the ID that Google gave the client
  readonly clientID: string | null;

  // null when it doesn't open
  readonly account: { readonly googleID: string; readonly email: string | null } | null;
  readonly refreshToken: string | null;
}

export interface TableRows {
  // rows about Google, and rows about what else v1 connected to
  readonly google: number;
  readonly other: number;
}

export interface V1GoogleSource {
  readonly connections: readonly V1GoogleConnection[];
  readonly rows: Readonly<Record<ConnectionTable, TableRows>>;
  readonly headAtMs: number;
}

export interface PlannedAccount {
  readonly accountID: string;
  readonly shortID: string;
  readonly googleID: string;
  readonly email: string;
  readonly refreshToken: string;
  readonly clientID: string;

  // as Google names them
  readonly scopes: readonly string[];
  readonly signedInAtMs: number;
  readonly endsAtMs: number | null;
  readonly offAtMs: number | null;
  readonly endedAtMs: number;
  readonly lastWorkedAtMs: number | null;
}

export interface Excluded {
  readonly table: ConnectionTable;
  readonly rows: number;
  readonly reason: string;
}

export interface GooglePlan {
  // the oldest first
  readonly accounts: readonly PlannedAccount[];
  readonly excluded: readonly Excluded[];

  // what you do yourself, in order
  readonly byHand: readonly string[];
}
