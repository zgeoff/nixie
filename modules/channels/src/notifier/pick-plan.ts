import { pickSentence } from '../notice/pick-sentence';
import type { NoticeLevel, NoticeSentence } from '../types';
import type { Trigger } from './pick-trigger';

// What the triggers of one batch window add up to: the loudest level among them, and whether any
// one of them breaks through quiet hours.
export interface Window {
  readonly level: NoticeLevel;
  readonly breaksThrough: boolean;
  readonly isNew: boolean;
}

// The notice that the user's screen shows now, as the notifier last sent it.
export interface LiveNotice {
  readonly count: number;
  readonly sentence: NoticeSentence;
}

export interface PlanFacts {
  readonly window: Window;
  readonly count: number;
  readonly isStopStanding: boolean;
  readonly live: LiveNotice | null;
  readonly isPresent: boolean;

  // the end of the quiet hours that the time falls in, or null outside them
  readonly quietEndMs: number | null;
  readonly nowMs: number;
  readonly recheckMs: number;
}

export type Plan =
  | { readonly kind: 'send'; readonly level: NoticeLevel }
  | { readonly kind: 'wait'; readonly untilMs: number }
  | { readonly kind: 'skip' };

export function mergeWindow(window: Window | null, trigger: Trigger): Window {
  return {
    level: window?.level === 'loud' || trigger.level === 'loud' ? 'loud' : 'quiet',
    breaksThrough: window?.breaksThrough === true || trigger.breaksThrough,
    isNew: window?.isNew === true || trigger.isNew,
  };
}

// Decides what a closed window does. A loud window waits while a client shows nixie, and waits out
// quiet hours unless one of its triggers breaks through, then sends only when an item or the stop
// still stands. A quiet window replaces the live notice, and only a new item starts one.
export function pickPlan(facts: PlanFacts): Plan {
  if (facts.window.level === 'loud') {
    return pickLoudPlan(facts);
  }

  if (facts.live !== null) {
    return isSame(facts) ? { kind: 'skip' } : { kind: 'send', level: 'quiet' };
  }

  if (facts.window.isNew && facts.count > 0 && !facts.isPresent) {
    return { kind: 'send', level: 'quiet' };
  }

  return { kind: 'skip' };
}

function pickLoudPlan(facts: PlanFacts): Plan {
  if (facts.count === 0 && !facts.isStopStanding) {
    return { kind: 'skip' };
  }

  if (facts.isPresent) {
    return { kind: 'wait', untilMs: facts.nowMs + facts.recheckMs };
  }

  if (facts.quietEndMs !== null && !facts.window.breaksThrough) {
    return { kind: 'wait', untilMs: facts.quietEndMs };
  }

  return { kind: 'send', level: 'loud' };
}

function isSame(facts: PlanFacts): boolean {
  const sentence = pickSentence(facts.count, facts.isStopStanding);

  return facts.live?.count === facts.count && facts.live.sentence === sentence;
}
