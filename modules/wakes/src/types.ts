import type { SubjectID, WiredRead, WiredTx } from '@heynixie/kernel';

// Match is what a rule of one source can ask for, such as a sender. The source declares it.
export interface NewWakeRule<Match> {
  readonly match: Match;

  // The thread to wake, as the action's cause names it, or another the user named.
  readonly threadID: string;

  // Counts the news from this time, such as when a mail was sent whose answer the rule waits for.
  readonly sinceMs: number;

  // null: until it is cancelled or its thread ends.
  readonly untilMs: number | null;

  // At most one wake in this time. News that comes sooner waits for it, together.
  readonly windowMs: number;
}

// replaced: a live rule of the source with the same match and thread took the new times, and keeps
// its ID.
export type SetWakeRule =
  | { readonly kind: 'set' | 'replaced'; readonly ruleID: string }
  | { readonly kind: 'no-thread' };

export interface WakeRule<Match> extends NewWakeRule<Match> {
  readonly ruleID: string;
}

export interface News<Match> {
  readonly atMs: number;

  // Whether a rule's match fits. Only the source knows what its news says.
  readonly fits: (match: Match) => boolean;
}

// One thread that the news is for: give wake to deliver, with the rules to name in the message.
export interface Wake {
  readonly threadID: string;
  readonly ruleIDs: readonly SubjectID<'wakes.rule'>[];
  readonly wake: { readonly atMs: number };
}

export interface WakeRules<Match> {
  readonly set: (wired: WiredTx, rule: NewWakeRule<Match>) => Promise<SetWakeRule>;

  // false when the source has no such live rule.
  readonly cancel: (wired: WiredTx, ruleID: string) => Promise<boolean>;
  readonly readRules: (wired: WiredRead) => Promise<readonly WakeRule<Match>[]>;

  // The threads this news is for, in the transaction that keeps the news and delivers it.
  readonly resolveWakes: (wired: WiredTx, news: News<Match>) => Promise<readonly Wake[]>;
}

export interface WakesTables {
  wakes_rules: {
    rule_id: string;

    // The event that holds what the rule matches.
    event_id: string;
    source: string;
    thread_id: string;
    since_ms: number;
    until_ms: number | null;
    window_ms: number;

    // The rule's last wake, which may still be to come.
    last_wake_at_ms: number | null;
  };
}

export interface WakesScope {
  readonly name: 'wakes';
  readonly tables: WakesTables;
  readonly subjects: 'wakes.rule';
}
