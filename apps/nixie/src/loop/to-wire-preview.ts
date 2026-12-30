import type { LoopUpdate } from '@heynixie/agent';
import type { TurnPreview } from '@heynixie/http-surface';
import { match } from 'ts-pattern';

// Each preview names the inbox whose turn it is about, and a page picks out those of the agents it
// shows.
export function toWirePreview(update: LoopUpdate): TurnPreview {
  return match(update)
    .returnType<TurnPreview>()
    .with({ kind: 'turn-started' }, (started) => ({
      kind: 'turn-started',
      threadID: started.threadID,
      turnID: started.turnID,
    }))
    .with({ kind: 'text-delta' }, (delta) => ({
      kind: 'text-delta',
      threadID: delta.threadID,
      turnID: delta.turnID,
      messageID: delta.messageID,
      text: delta.text,
    }))
    .with({ kind: 'call' }, (call) => ({
      kind: 'tool-use',
      threadID: call.threadID,
      turnID: call.turnID,
      name: call.name,
    }))
    .with({ kind: 'call-ended' }, (ended) => ({
      kind: 'tool-use-ended',
      threadID: ended.threadID,
      turnID: ended.turnID,
      name: ended.name,
      outcome: ended.outcome,
    }))
    .with({ kind: 'turn-ended' }, (ended) => ({
      kind: 'turn-ended',
      threadID: ended.threadID,
      turnID: ended.turnID,
      outcome: ended.outcome,
    }))
    .with({ kind: 'retry-wait' }, (wait) => ({
      kind: 'retry-wait',
      threadID: wait.threadID,
      reason: wait.reason,
      nextAtMs: wait.nextAtMs,
    }))
    .with({ kind: 'model-wait' }, (wait) => ({
      kind: 'model-wait',
      threadID: wait.threadID,
      waitsFor: wait.waitsFor,
    }))
    .with({ kind: 'retry-wait-ended' }, (ended) => ({
      kind: 'retry-wait-ended',
      threadID: ended.threadID,
    }))
    .exhaustive();
}
