import type { Effect, JsonValue, PolicyInput, Presence, WiredRead } from '@heynixie/kernel';

type Place = PolicyInput['impact']['destinations'][number];

// The log's place of the event that put the place on a list that another feature keeps, or null when it
// isn't on it, read in the policy's own transaction.
export type ListKeeper = (
  wired: WiredRead,
  place: Place,
) => Promise<{ readonly sinceSeq: number } | null>;

// Something else a card can do about the action. The client runs it as you, then approves the action.
export interface CardOffer {
  // such as Mark shop.example known
  readonly label: string;
  readonly operation: string;
  readonly input: JsonValue;
}

interface WidenByRule {
  readonly actorID: string;
  readonly operations: readonly string[];
}

// recent: a tap inside the window. every-time: a tap made for this one action.
export type Tap = 'none' | 'recent' | 'every-time';

// Everything the distribution chooses about consent. The package has no default for any of it.
export interface ConsentOptions {
  // your actor ID: your own actions never meet the rules
  readonly you: string;

  // ask: an action of the assistant's that widens access always becomes a question
  readonly widensAccess: 'ask' | 'by-rule';

  // the operations each actor may widen access with by rule alone, past the ask above
  readonly widenByRule: readonly WidenByRule[];

  // An action of anyone but you with one of these effects asks, whatever an allow rule says.
  readonly alwaysAsk: readonly Effect[];

  // Reads that nixie makes by itself, such as the memory a turn opens with, by operation: only a deny
  // stops one. The list does nothing for an action that changes data or widens access, and alwaysAsk
  // wins over it. The assistant can't choose an operation listed here.
  readonly neverAsk: readonly string[];

  // No card offers a standing rule for these effects, and no suggestion covers them.
  readonly neverStanding: readonly Effect[];

  // The types of thing that come and go, such as one run of a task. nixie counts them when it judges
  // an action, but leaves them out of each rule it offers or suggests, so the rule outlasts them. A
  // rule that would then name nothing the action uses keeps them.
  readonly leftOutOfOfferedRules: readonly string[];

  // The tap that approving an action takes, and that doing it yourself takes, by an effect or an
  // operation. One that widens access or always asks takes a recent tap when no name here says
  // otherwise. none for the whole table: nixie has no way to take a tap, so nothing needs one.
  readonly tapLevels: 'none' | Readonly<Record<Effect, Tap>>;

  // The actors whose approval counts as a recent tap, though they can't take one, such as whoever types
  // a command on nixie's own machine. It never counts as an every-time one. Left out, no actor's does.
  readonly recentWithoutTap?: readonly string[];

  // Whether the evidence is good enough. The transport already checked what it covers.
  readonly isPresent: (presence: Presence, level: Exclude<Tap, 'none'>) => boolean;

  // true: only a deny changed after an answer stops a later attempt; false: any matching deny does
  readonly latestWordWins: boolean;
  readonly questionLimitMs: number;

  // how long a question about each named operation waits, in place of the limit above
  readonly questionLimitByOperationMs?: Readonly<Record<string, number>>;
}
