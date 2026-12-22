import type { Listing, PolicyInput, Presence, WiredRead } from '@heynixie/kernel';

type Place = PolicyInput['impact']['destinations'][number];

// Whether a list that another feature keeps holds the place, read in the policy's own transaction.
export type ListKeeper = (wired: WiredRead, place: Place) => Promise<boolean>;

interface WidenByRule {
  readonly actorID: string;
  readonly operations: readonly string[];
}

// The standard distribution's consent choices, and the two small reads the policy needs from
// settings and from a transport.
export interface RulesPolicyConfig {
  // your actor ID: your own actions never meet the rules
  readonly you: string;

  // the zone a condition's local time reads
  readonly readZone: () => string;

  // Every operation the host offers, with its effects and the input fields it marks as free text.
  // Read each time, because a feature can bring operations while nixie runs.
  readonly operations: () => readonly Pick<Listing, 'operation' | 'effects' | 'content'>[];

  // Every subject type that an installed feature or service declares, so a rule that names another in
  // its cause gets a warning. Left out, no cause gets one.
  readonly causeTypes?: ReadonlySet<string>;

  // whether another feature brought the operation, such as a connected server's tool
  readonly isBrought: (operation: string) => boolean;

  // whether the presence a transport verified is a fresh tap bound to this input
  readonly isFreshTap: (presence: Presence, inputDigest: string) => boolean;

  // the keeper of each list of places a rule can name, such as @known for the places the user knows
  readonly placeLists?: Readonly<Record<string, ListKeeper>>;

  // ask: an action of the assistant's that widens access always becomes a question
  readonly widensAccess: 'ask' | 'by-rule';

  // the operations each actor may widen access with by rule alone, past the ask above
  readonly widenByRule: readonly WidenByRule[];

  // tap-to-widen: widening access, or approving a widening, needs a fresh tap
  readonly presence: 'tap-to-widen' | 'none';

  // true: only a deny changed after an answer stops a later attempt; false: any matching deny does
  readonly latestWordWins: boolean;
  readonly questionLimitMs: number;

  // how long a question about each named operation waits, in place of the limit above
  readonly questionLimitByOperationMs?: Readonly<Record<string, number>>;
}
