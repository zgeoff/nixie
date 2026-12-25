import type { SubjectRef } from '@heynixie/kernel';
import type { Step } from '@heynixie/threads';
import type { CallsScope } from '../types.ts';

export type CallStep = Step<CallsScope>;

// What one speech session was given, which a forget may take away. The model keeps every word it got
// until the session ends.
export interface Given {
  // The messages of the call's thread that it read or that came of it.
  readonly messageIDs: Set<string>;

  // What its tool results copied words from.
  readonly sources: SubjectRef[];

  // The tools' instructions and other items that its results showed it.
  readonly items: string[];

  // Some result can't say what it copied, so any forget may have taken its words.
  isUntraced: boolean;

  // The last forget that what it was given is newer than.
  forgetSeq: number;
}
