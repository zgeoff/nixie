import type { EventID, SubjectRef } from '@heynixie/kernel';
import type { Step } from '@heynixie/threads';
import type { CallsScope } from '../types.ts';

export type CallStep = Step<CallsScope>;

// What one speech session was given, which a forget may take away. The model keeps every word it got
// until the session ends.
export interface Given {
  // The messages of the call's thread that it read or that came of it.
  readonly messageIDs: Set<string>;

  // The records of the tool results that it got. A forget of what a result copied erases its words.
  readonly toolUseIDs: Set<EventID>;

  // What its own tool results copied words from.
  readonly sources: SubjectRef[];

  // The tools' instructions and other items that its results showed it.
  readonly items: string[];

  // The last forget that what it was given is newer than.
  forgetSeq: number;
}

// One thing that was said on a call, came for it, or came of one of its tools.
export interface CallLine {
  readonly who: 'caller' | 'you' | 'news' | 'tool';
  readonly text: string;

  // Nobody knows how much of it was heard.
  readonly isCutShort: boolean;
  readonly from:
    | { readonly kind: 'message'; readonly messageID: string }
    | {
        readonly kind: 'tool-use';
        readonly eventID: EventID;
        readonly copies: readonly SubjectRef[];
      };
}
