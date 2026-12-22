import type { WirePreview } from '@heynixie/contract';
import { P, match } from 'ts-pattern';
import type {
  EndedCall,
  EndedTurn,
  Message,
  ToolUseEnded,
  TurnCall,
  TurnPreview,
} from './types.ts';

export interface LiveConversation {
  readonly messages: readonly Message[];
  readonly forgottenIDs: readonly string[];
  readonly turn: TurnPreview | null;
  readonly endedTurns: readonly EndedTurn[];
}

// opened: the stream opened, and tells of a turn that still runs right after. read: messages a
// catch-up read after the newest one shown. forgotten: messages nixie reports forgotten. preview: one
// step of the conversation's running turn.
export type ConversationChange =
  | { readonly kind: 'opened' }
  | { readonly kind: 'read'; readonly messages: readonly Message[]; readonly youID: string }
  | { readonly kind: 'forgotten'; readonly messageIDs: readonly string[] }
  | { readonly kind: 'preview'; readonly preview: WirePreview };

export const emptyLiveConversation: LiveConversation = {
  messages: [],
  forgottenIDs: [],
  turn: null,
  endedTurns: [],
};

export function applyConversationChange(
  state: LiveConversation,
  change: ConversationChange,
  newestMessageID: string | null,
): LiveConversation {
  return match(change)
    .with({ kind: 'opened' }, () => ({ ...state, turn: null }))
    .with({ kind: 'read' }, (read) => ({
      ...state,
      messages: [...state.messages, ...read.messages],
      turn:
        state.turn !== null && read.messages.some((message) => !isFrom(message, read.youID))
          ? { ...state.turn, text: '' }
          : state.turn,
    }))
    .with({ kind: 'forgotten' }, (forgotten) => ({
      ...state,
      forgottenIDs: [...new Set([...state.forgottenIDs, ...forgotten.messageIDs])],
    }))
    .with({ kind: 'preview' }, (preview) => applyPreview(state, preview.preview, newestMessageID))
    .exhaustive();
}

function isFrom(message: Message, actorID: string): boolean {
  return message.author.kind === 'actor' && message.author.actorID === actorID;
}

function applyPreview(
  state: LiveConversation,
  preview: WirePreview,
  newestMessageID: string | null,
): LiveConversation {
  return match(preview)
    .returnType<LiveConversation>()
    .with({ kind: 'turn-started' }, (started) => ({
      ...state,
      turn: { turnID: started.turnID, text: '', calls: [] },
    }))
    .with({ kind: 'text-delta' }, (delta) => {
      const turn = pickTurn(state.turn, delta.turnID);

      return { ...state, turn: { ...turn, text: turn.text + delta.text } };
    })
    .with({ kind: 'tool-use' }, (use) => {
      const turn = pickTurn(state.turn, use.turnID);

      return {
        ...state,
        turn: { ...turn, calls: [...turn.calls, { name: use.name, outcome: null }] },
      };
    })
    .with({ kind: 'tool-use-ended' }, (ended) => {
      const turn = pickTurn(state.turn, ended.turnID);

      return { ...state, turn: { ...turn, calls: endCall(turn.calls, ended) } };
    })
    .with({ kind: P.union('retry-wait', 'retry-wait-ended') }, () => state)
    .with({ kind: 'turn-ended' }, (ended) => ({
      ...state,
      turn: null,
      endedTurns: [
        ...state.endedTurns,
        {
          turnID: ended.turnID,
          outcome: ended.outcome,
          calls: state.turn?.turnID === ended.turnID ? state.turn.calls.map(endCallUnseen) : [],
          afterMessageID: newestMessageID,
        },
      ],
    }))
    .exhaustive();
}

// A stream that opened in the middle of a turn sees no start, so its first preview starts the turn.
function pickTurn(turn: TurnPreview | null, turnID: string): TurnPreview {
  return turn?.turnID === turnID ? turn : { turnID, text: '', calls: [] };
}

function endCall(calls: readonly TurnCall[], ended: ToolUseEnded): readonly TurnCall[] {
  const index = calls.findIndex((call) => call.name === ended.name && call.outcome === null);

  return index === -1
    ? [...calls, { name: ended.name, outcome: ended.outcome }]
    : calls.with(index, { name: ended.name, outcome: ended.outcome });
}

function endCallUnseen(call: TurnCall): EndedCall {
  return { name: call.name, outcome: call.outcome ?? 'unseen' };
}
