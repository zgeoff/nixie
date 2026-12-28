import type { SubjectRef } from '@heynixie/kernel';
import type { Step } from '@heynixie/threads';
import type { CallsScope } from '../types.ts';

export type CallStep = Step<CallsScope>;

export interface Given {
  // What its own tool results copied words from.
  readonly sources: SubjectRef[];

  // The tools' instructions and other items that its results showed it.
  readonly items: string[];
}

// One thing that was said on a call, came for it, or came of one of its tools.
export interface CallLine {
  readonly who: 'caller' | 'you' | 'news' | 'tool';
  readonly text: string;

  // Nobody knows how much of it was heard.
  readonly isCutShort: boolean;
}
