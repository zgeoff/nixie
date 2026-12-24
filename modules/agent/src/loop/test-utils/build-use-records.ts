import type { LoopRecord } from '../state/types.ts';

// The records of one answer with one tool use that is done, from a place in the log on.
export function buildUseRecords(seq: number, name: string) {
  const base = { atMs: 0, erased: false, turnID: 'turn-1' };

  return [
    {
      ...base,
      seq,
      eventID: `message-${String(seq)}`,
      kind: 'message',
      requestID: `request-${String(seq)}`,
      stop: 'tool_uses',
      toolUses: [{ id: 'call-1', name }],
      contextTokens: null,
      reply: null,
    },
    {
      ...base,
      seq: seq + 1,
      eventID: `input-${String(seq)}`,
      kind: 'tool-use-input',
      toolUseID: 'call-1',
    },
    {
      ...base,
      seq: seq + 2,
      eventID: `end-${String(seq)}`,
      kind: 'tool-use-ended',
      toolUseID: 'call-1',
      outcome: 'done',
      sources: [],
      shownItems: [],
      isPrivate: false,
      isUntraced: false,
      endsTurn: false,
      hasChanged: false,
      loads: [],
    },
  ] as const satisfies readonly LoopRecord[];
}
