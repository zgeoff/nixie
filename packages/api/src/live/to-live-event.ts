import { match } from 'ts-pattern';
import type { LoopUpdate } from '../types.ts';
import type { LiveEvent } from './types.ts';

// The client sees the conversation's turns, so an update of another thread, such as a task, is dropped.
export function toLiveEvent(update: LoopUpdate, threadID: string): LiveEvent | null {
  if (update.threadID !== threadID) {
    return null;
  }

  return match(update)
    .returnType<LiveEvent>()
    .with({ kind: 'turn-started' }, (started) => ({ kind: 'turn-started', turnID: started.turnID }))
    .with({ kind: 'text-delta' }, (delta) => ({
      kind: 'delta',
      turnID: delta.turnID,
      text: delta.text,
    }))
    .with({ kind: 'call' }, (call) => ({ kind: 'call', turnID: call.turnID, name: call.name }))
    .with({ kind: 'call-ended' }, (ended) => ({
      kind: 'call-ended',
      turnID: ended.turnID,
      name: ended.name,
      outcome: ended.outcome,
    }))
    .with({ kind: 'turn-ended' }, (ended) => ({
      kind: 'turn-ended',
      turnID: ended.turnID,
      outcome: ended.outcome,
    }))
    .exhaustive();
}
