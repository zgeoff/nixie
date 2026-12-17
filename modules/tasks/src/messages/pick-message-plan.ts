import { CONVERSATION_ID } from '../constants.ts';
import type { MessageHold, TaskMessagedClear, TaskState } from '../types.ts';

export interface MessageRequest {
  readonly from: string;
  readonly to: string;
  readonly wake: boolean;
}

export interface MessageFacts {
  readonly senderHop: number;

  // The receiving task's state, conversation for the main thread, or null for no such task.
  readonly receiver: TaskState | 'conversation' | null;

  // true when the owner already heard, since they last wrote, that messages passed the limit.
  readonly isLimitTold: boolean;
  readonly hopLimit: number;
}

export type MessagePlan =
  | {
      readonly kind: 'send';
      readonly hop: number;
      readonly state: TaskMessagedClear['state'];
      readonly wakes: boolean;
      readonly hold: MessageHold | null;

      // true when the message passed the limit and the owner hears of it now.
      readonly tellsOwner: boolean;
    }
  | { readonly kind: 'refused'; readonly reason: 'self' | 'not-found' | 'ended' };

// v1's message rules. Each message counts one hop past its sender's. Past the limit, a task still
// gets the message but no wake, the main thread does not get it, and the owner hears once.
export function pickMessagePlan(request: MessageRequest, facts: MessageFacts): MessagePlan {
  if (request.from === request.to) {
    return { kind: 'refused', reason: 'self' };
  }

  if (facts.receiver === null) {
    return { kind: 'refused', reason: 'not-found' };
  }

  if (
    facts.receiver !== CONVERSATION_ID &&
    facts.receiver !== 'running' &&
    facts.receiver !== 'limited' &&
    facts.receiver !== 'idle'
  ) {
    return { kind: 'refused', reason: 'ended' };
  }

  const hop = facts.senderHop + 1;
  const isPastLimit = hop > facts.hopLimit;

  // A task resting between a job's runs reads the message when the next run opens.
  if (facts.receiver === 'idle') {
    return {
      kind: 'send',
      hop,
      state: 'next-run',
      wakes: false,
      hold: 'next-run',
      tellsOwner: false,
    };
  }

  if (facts.receiver === CONVERSATION_ID) {
    return isPastLimit
      ? {
          kind: 'send',
          hop,
          state: 'held',
          wakes: false,
          hold: 'hop-limit',
          tellsOwner: !facts.isLimitTold,
        }
      : { kind: 'send', hop, state: 'sent', wakes: true, hold: null, tellsOwner: false };
  }

  const isHeld = request.wake && isPastLimit;

  return {
    kind: 'send',
    hop,
    state: 'sent',
    wakes: request.wake && !isPastLimit,
    hold: isHeld ? 'hop-limit' : null,
    tellsOwner: isHeld && !facts.isLimitTold,
  };
}
