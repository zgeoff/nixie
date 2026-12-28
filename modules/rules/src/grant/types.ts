import type { SubjectRef, WiredReadPort } from '@heynixie/kernel';
import type { GrantChanges } from '../propose/collect-grant-changes.ts';
import type { MatchFields } from '../types.ts';

export interface RestoredFields {
  readonly effects: MatchFields['effects'];
  readonly impact: MatchFields['impact'];
  readonly operations: readonly string[];
}

// What rules for one subject would cover, such as a task. The distribution reads it from the feature
// that owns the subject.
export interface Grant {
  // the subject in full words, as they stand inside a sentence, such as: the task "Sort mail"
  readonly name: string;

  // the subject type of one of its runs, and the actor its runs act as
  readonly runType: string;
  readonly actorID: string;

  // False for a subject that started at once and runs once, whose first question comes while you are
  // there.
  readonly runsAgain: boolean;

  // List every operation the subject can use now, including when it was given everything.
  // An empty list suppresses the offer.
  readonly operations: readonly string[];

  // the places outside nixie that its tools may reach, as parseGrantPlaces gives them
  readonly places: readonly string[];

  // each limit, skill and account that its card shows
  readonly settings: readonly GrantSetting[];

  // What it had before a change that gives it more, so the card names only what is added. Null for a
  // first card.
  readonly had: Pick<Grant, 'operations' | 'places'> | null;
}

interface GrantSetting {
  readonly label: string;

  // null when it stays as it is
  readonly before: readonly string[] | null;
  readonly after: readonly string[];
}

export interface GrantHistoryEntry {
  readonly seq: number;
  readonly effects: ReadonlySet<string>;
  readonly places: readonly string[];
}

export interface GrantWiring {
  // The grant of any subject, or null for one that has none, such as one that is missing or has ended.
  readonly read: WiredReadPort<[subject: SubjectRef], Grant | null>;
}

export interface ReadGrantChanges extends GrantChanges {
  // the places a deny refuses the subject, in words: one that it lists, or every place of a kind
  readonly refusedPlaces: readonly string[];
}

// The rules that would let one subject's runs go without asking, in words.
export interface GrantProposal {
  readonly changes: readonly string[];
  readonly mayStillAsk: readonly string[];
  readonly refused: readonly string[];

  // the subject's places that a deny refuses, and each kind of which it refuses every place, such as
  // every site
  readonly refusedPlaces: readonly string[];

  // how other rules decide calls beyond the grant's places
  readonly elsewhere: string;
}
