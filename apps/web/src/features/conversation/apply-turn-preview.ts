import type { WirePreview } from '@heynixie/contract';
import { P, match } from 'ts-pattern';
import type { CutReply, ReplyPreview, ToolUseEnded, TurnCall, TurnPreview } from './types.ts';

export interface LiveConversation {
  readonly replies: readonly ReplyPreview[];
  readonly turn: TurnPreview | null;

  // the turns that ended while this page watched
  readonly endedTurnIDs: readonly string[];

  // the replies whose stream broke off, until their turn streams again
  readonly cutReplies: readonly CutReply[];
}

export const emptyLiveConversation: LiveConversation = {
  replies: [],
  turn: null,
  endedTurnIDs: [],
  cutReplies: [],
};

// Keeps the words of the reply on its way when the stream opens again, which sends none of them.
export function applyReopening(state: LiveConversation): LiveConversation {
  return { ...emptyLiveConversation, cutReplies: keepCutReply(state) };
}

// Takes in one step of an inbox's running turn.
export function applyTurnPreview(state: LiveConversation, preview: WirePreview): LiveConversation {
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

      const resumed = [...state.replies, ...state.cutReplies].find(
        (reply) => reply.messageID === messageID,
      );

      return {
        ...state,
        replies: keepReply(state, turn).filter((reply) => reply !== resumed),
        turn: {
          ...clearText(turn),
          ...(messageID === undefined ? {} : { messageID }),
          text: (resumed?.text ?? '') + delta.text,
        },

        // Words under another ID mean that the reply started again.
        cutReplies: state.cutReplies.filter((reply) => reply.turnID !== delta.turnID),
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
      cutReplies:
        ended.outcome === 'interrupted' && state.turn?.turnID === ended.turnID
          ? keepCutReply(state)
          : state.cutReplies,
      endedTurnIDs: [...state.endedTurnIDs, ended.turnID],
    }))
    .exhaustive();
}

// A preview of a turn whose start the page missed starts the turn.
function pickTurn(turn: TurnPreview | null, turnID: string): TurnPreview {
  return turn?.turnID === turnID ? turn : { turnID, text: '', calls: [] };
}

// A later request can stream before the read catches up with the earlier answer.
function keepReply(state: LiveConversation, turn: TurnPreview): readonly ReplyPreview[] {
  return turn.messageID === undefined || turn.text.trim() === ''
    ? state.replies
    : [...state.replies, { messageID: turn.messageID, text: turn.text }];
}

function clearText(turn: TurnPreview): TurnPreview {
  return { turnID: turn.turnID, calls: turn.calls, text: '' };
}

function endCall(calls: readonly TurnCall[], ended: ToolUseEnded): readonly TurnCall[] {
  const index = calls.findIndex((call) => call.name === ended.name && call.outcome === null);

  return index === -1
    ? [...calls, { name: ended.name, outcome: ended.outcome }]
    : calls.map((call, position) =>
        position === index ? { name: ended.name, outcome: ended.outcome } : call,
      );
}

function keepCutReply(state: LiveConversation): readonly CutReply[] {
  const turn = state.turn;

  return turn?.messageID === undefined || turn.text.trim() === ''
    ? state.cutReplies
    : [...state.cutReplies, { turnID: turn.turnID, messageID: turn.messageID, text: turn.text }];
}
