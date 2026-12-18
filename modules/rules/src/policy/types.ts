import type {
  Destination,
  InstalledOperationFacts,
  PolicyInput,
  Presence,
  WiredRead,
} from '@heynixie/kernel';

export type ReadIsListed = (
  wired: WiredRead,
  place: Destination,
  input: PolicyInput,
) => Promise<boolean>;

interface WidenByRule {
  readonly actorID: string;
  readonly operations: readonly string[];
}

// The standard distribution's consent choices, and the two small reads the policy needs from
// settings and from a transport.
export interface RulesPolicyConfig {
  // your actor ID: your own actions never meet the rules
  readonly you: string;

  // Every operation there is now, as listOperations gives them. Asked each time, because a connected
  // feature comes and goes while nixie runs.
  readonly operations: () => readonly InstalledOperationFacts[];

  // the zone a condition's local time reads
  readonly readZone: () => string;

  // whether the presence a transport verified is a fresh tap bound to this input
  readonly isFreshTap: (presence: Presence, inputDigest: string) => boolean;

  // Lists of places that other features keep, by the name a rule writes, such as @known for the places
  // the user knows or @task for the ones a job names. Each reads in the policy's own transaction.
  readonly placeLists?: Readonly<Record<string, ReadIsListed>>;

  // ask: an action of the assistant's that widens access always becomes a question
  readonly widensAccess: 'ask' | 'by-rule';

  // an action with any of these effects becomes a question, whatever an allow rule says
  readonly alwaysAsk: readonly string[];

  // the operations each actor may widen access with by rule alone, past the ask above
  readonly widenByRule: readonly WidenByRule[];

  // tap-to-widen: widening access, or approving a widening, needs a fresh tap
  readonly presence: 'tap-to-widen' | 'none';

  // true: only a deny changed after an answer stops a later attempt; false: any matching deny does
  readonly latestWordWins: boolean;
  readonly questionLimitMs: number;
}
