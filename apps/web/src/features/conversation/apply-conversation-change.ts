import type { WirePreview } from '@heynixie/contract';
import { P, match } from 'ts-pattern';
import { clearText } from './clear-text.ts';
import { dropReplies } from './drop-replies.ts';
import type {
  EndedTurn,
  Message,
  ReplyPreview,
  ToolUseEnded,
  TurnCall,
  TurnPreview,
} from './types.ts';

export interface LiveConversation {
  readonly replies: readonly ReplyPreview[];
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
  | { readonly kind: 'read'; readonly reopened?: boolean; readonly messages: readonly Message[] }
  | { readonly kind: 'said'; readonly messageID: string; readonly erased: boolean }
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

      // A commit may have beaten both notifications. Keep the words through the reconnect read.
      replies: state.turn === null ? state.replies : keepReply(state, state.turn, true),
      turn: null,
    }))
    .with({ kind: 'read' }, (read) => {
      const next = dropReplies(
        state,
        new Set(read.messages.map((message) => message.messageID)),
        read.reopened,
      );

      // Older producers give us no ID. An assistant read can replace their active text,
      // but we cannot carry it past the turn or distinguish concurrent replies.
      const turn = next.turn;

      return {
        ...next,
        messages: [...state.messages, ...read.messages],
        turn:
          turn !== null &&
          turn.messageID === undefined &&
          read.messages.some(
            (message) => message.author.kind === 'sender' && message.author.sender === 'assistant',
          )
            ? clearText(turn)
            : turn,
      };
    })
    .with({ kind: 'said' }, (said) => {
      if (said.erased) {
        return forgetReplies(state, [said.messageID]);
      }

      const index = state.replies.findIndex(
        (reply) => reply.untilRead === true && reply.messageID === said.messageID,
      );

      const pending = state.replies[index];

      if (pending !== undefined) {
        return {
          ...state,
          replies: state.replies.map((reply, position) =>
            position === index ? { messageID: pending.messageID, text: pending.text } : reply,
          ),
        };
      }

      if (state.turn?.messageID !== said.messageID) {
        return state;
      }

      return { ...state, replies: keepReply(state, state.turn), turn: clearText(state.turn) };
    })
    .with({ kind: 'forgotten' }, (forgotten) => forgetReplies(state, forgotten.messageIDs))
    .with({ kind: 'preview' }, (preview) => applyPreview(state, preview.preview, newestMessageID))
    .exhaustive();
}

// A later request can stream before the log or the read catches up with the earlier answer.
function keepReply(
  state: LiveConversation,
  turn: TurnPreview,
  untilRead = false,
): readonly ReplyPreview[] {
  return turn.messageID === undefined || turn.text.trim() === ''
    ? state.replies
    : [
        ...state.replies,
        { messageID: turn.messageID, text: turn.text, ...(untilRead ? { untilRead: true } : {}) },
      ];
}

function forgetReplies(state: LiveConversation, ids: readonly string[]): LiveConversation {
  return {
    ...dropReplies(state, new Set(ids)),
    forgottenIDs: [...new Set([...state.forgottenIDs, ...ids])],
  };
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
      const messageID = delta.messageID;

      if (turn.messageID === messageID) {
        return { ...state, turn: { ...turn, text: turn.text + delta.text } };
      }

      if (
        messageID !== undefined &&
        (state.forgottenIDs.includes(messageID) ||
          state.messages.some((message) => message.messageID === messageID))
      ) {
        return state;
      }

      const resumed = state.replies.find((reply) => reply.messageID === messageID);

      return {
        ...state,
        replies: keepReply(state, turn).filter((reply) => reply !== resumed),
        turn: {
          ...clearText(turn),
          ...(messageID === undefined ? {} : { messageID }),
          text: (resumed?.text ?? '') + delta.text,
        },
      };
    })
    .with({ kind: 'tool-use' }, (use) => {
      const turn = pickTurn(state.turn, use.turnID);

      return {
        ...state,
        replies: keepReply(state, turn),
        turn: { ...clearText(turn), calls: [...turn.calls, { name: use.name, outcome: null }] },
      };
    })
    .with({ kind: 'tool-use-ended' }, (ended) => {
      const turn = pickTurn(state.turn, ended.turnID);

      return { ...state, turn: { ...turn, calls: endCall(turn.calls, ended) } };
    })
    .with({ kind: P.union('retry-wait', 'model-wait') }, () => ({
      ...state,

      // Saving retries reuse the answer. The producer restarts the turn when it discards text.
      turn:
        state.turn === null || state.turn.messageID !== undefined
          ? state.turn
          : clearText(state.turn),
    }))
    .with({ kind: P.union('retry-wait-ended', 'feature') }, () => state)
    .with({ kind: 'turn-ended' }, (ended) => ({
      ...state,
      turn: state.turn?.turnID === ended.turnID ? null : state.turn,

      replies:
        ended.outcome === 'finished' && state.turn?.turnID === ended.turnID
          ? keepReply(state, state.turn)
          : state.replies,
      endedTurns: [
        ...state.endedTurns,
        {
          turnID: ended.turnID,
          outcome: ended.outcome,
          ...(ended.outcome === 'interrupted' &&
          state.turn?.turnID === ended.turnID &&
          state.turn.messageID !== undefined
            ? { messageID: state.turn.messageID }
            : {}),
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
    : calls.map((call, position) =>
        position === index ? { name: ended.name, outcome: ended.outcome } : call,
      );
}
