import type { Effect, PolicyInput, Presence, WiredRead } from '@heynixie/kernel';

type Place = PolicyInput['impact']['destinations'][number];

// Whether a list that another feature keeps holds the place, read in the policy's own transaction.
export type ListKeeper = (wired: WiredRead, place: Place) => Promise<boolean>;

interface WidenByRule {
  readonly actorID: string;
  readonly operations: readonly string[];
}

// recent: a tap inside the window. fresh: a tap made for this one action.
export type Tap = 'none' | 'recent' | 'fresh';

// Everything the distribution chooses about consent. The package has no default for any of it.
export interface ConsentOptions {
  // your actor ID: your own actions never meet the rules
  readonly you: string;

  // ask: an action of the assistant's that widens access always becomes a question
  readonly widensAccess: 'ask' | 'by-rule';

  // the operations each actor may widen access with by rule alone, past the ask above
  readonly widenByRule: readonly WidenByRule[];

  // The tap that approving an action takes, and that doing it yourself takes, by an effect or an
  // operation. One that widens access takes a recent tap when no name here says otherwise. none for
  // the whole table: nixie has no way to take a tap, so nothing needs one.
  readonly tapLevels: 'none' | Readonly<Record<Effect, Tap>>;

  // Whether the evidence is good enough. The transport already checked what it covers.
  readonly isPresent: (presence: Presence, level: Exclude<Tap, 'none'>) => boolean;

  // true: only a deny changed after an answer stops a later attempt; false: any matching deny does
  readonly latestWordWins: boolean;
  readonly questionLimitMs: number;

  // how long a question about each named operation waits, in place of the limit above
  readonly questionLimitByOperationMs?: Readonly<Record<string, number>>;
}
