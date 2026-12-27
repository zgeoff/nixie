import type { WirePreview } from '@heynixie/contract';
import { P, match } from 'ts-pattern';
import type { EndedTurn, Message, ToolUseEnded, TurnCall, TurnPreview } from './types.ts';

interface PendingReply {
  readonly afterCalls: number;
  readonly turnID: string;
  readonly messageID: string | null;
  readonly text: string;
}

export interface LiveConversation {
  readonly replies: readonly PendingReply[];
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
  | { readonly kind: 'read'; readonly messages: readonly Message[] }
  | { readonly kind: 'said'; readonly messageID: string; readonly erased: boolean }
  | { readonly kind: 'closed'; readonly turnID: string }
  | { readonly kind: 'forgotten'; readonly messageIDs: readonly string[] }
  | { readonly kind: 'preview'; readonly preview: WirePreview };

export const emptyLiveConversation: LiveConversation = {
  replies: [],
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
    .with({ kind: 'opened' }, () => ({
      ...state,
      turn: null,
      replies: state.replies.filter((reply) => reply.messageID !== null),
    }))
    .with({ kind: 'read' }, (read) => ({
      ...state,
      messages: [...state.messages, ...read.messages],
      replies: state.replies.filter(
        (reply) => !read.messages.some((message) => message.messageID === reply.messageID),
      ),
    }))
    .with({ kind: 'said' }, (said) => {
      // A thread saves its own replies in order. A tool or finish preview can overtake the save.
      const waiting = state.replies.some((reply) => reply.messageID === null);
      const replies = waiting ? state.replies : queueReply(state, state.turn);
      const next = replies.find((reply) => reply.messageID === null);

      if (next === undefined) {
        return state;
      }

      const messageID = said.messageID;

      const hidden =
        said.erased ||
        state.forgottenIDs.includes(messageID) ||
        state.messages.some((message) => message.messageID === messageID);

      return {
        ...state,
        turn: waiting || state.turn === null ? state.turn : { ...state.turn, text: '' },
        replies: hidden
          ? replies.filter((reply) => reply !== next)
          : replies.with(replies.indexOf(next), { ...next, messageID }),
      };
    })
    .with({ kind: 'closed' }, (closed) => ({
      ...state,
      replies: state.replies.filter(
        (reply) => reply.turnID !== closed.turnID || reply.messageID !== null,
      ),
      turn: state.turn?.turnID === closed.turnID ? { ...state.turn, text: '' } : state.turn,
    }))
    .with({ kind: 'forgotten' }, (forgotten) => ({
      ...state,
      replies: state.replies.filter(
        (reply) => reply.messageID === null || !forgotten.messageIDs.includes(reply.messageID),
      ),
      forgottenIDs: [...new Set([...state.forgottenIDs, ...forgotten.messageIDs])],
    }))
    .with({ kind: 'preview' }, (preview) => applyPreview(state, preview.preview, newestMessageID))
    .exhaustive();
}

function queueReply(state: LiveConversation, turn: TurnPreview | null): readonly PendingReply[] {
  return turn === null || turn.text.trim() === ''
    ? state.replies
    : [
        ...state.replies,
        { turnID: turn.turnID, afterCalls: turn.calls.length, text: turn.text, messageID: null },
      ];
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
        replies: queueReply(state, turn),
        turn: { ...turn, text: '', calls: [...turn.calls, { name: use.name, outcome: null }] },
      };
    })
    .with({ kind: 'tool-use-ended' }, (ended) => {
      const turn = pickTurn(state.turn, ended.turnID);

      return { ...state, turn: { ...turn, calls: endCall(turn.calls, ended) } };
    })
    .with({ kind: P.union('retry-wait', 'model-wait') }, () => ({
      ...state,
      turn: state.turn === null ? null : { ...state.turn, text: '' },
    }))
    .with({ kind: P.union('retry-wait-ended', 'feature') }, () => state)
    .with({ kind: 'turn-ended' }, (ended) => ({
      ...state,
      turn: state.turn?.turnID === ended.turnID ? null : state.turn,

      replies:
        ended.outcome === 'finished' && state.turn?.turnID === ended.turnID
          ? queueReply(state, state.turn)
          : state.replies,
      endedTurns: [
        ...state.endedTurns,
        {
          turnID: ended.turnID,
          outcome: ended.outcome,
          text:
            ended.outcome === 'interrupted' && state.turn?.turnID === ended.turnID
              ? state.turn.text
              : '',
          afterMessageID: newestMessageID,
        },
      ],
    }))
    .exhaustive();
}

// A preview of a turn whose start the page missed starts the turn.
function pickTurn(turn: TurnPreview | null, turnID: string): TurnPreview {
  return turn?.turnID === turnID ? turn : { turnID, text: '', calls: [] };
}

function endCall(calls: readonly TurnCall[], ended: ToolUseEnded): readonly TurnCall[] {
  const index = calls.findIndex((call) => call.name === ended.name && call.outcome === null);

  return index === -1
    ? [...calls, { name: ended.name, outcome: ended.outcome }]
    : calls.with(index, { name: ended.name, outcome: ended.outcome });
}
