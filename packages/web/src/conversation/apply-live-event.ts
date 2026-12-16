import { match } from 'ts-pattern';
import type { LiveEvent, Message } from '../types.ts';

type CallEnded = Extract<LiveEvent, { kind: 'call-ended' }>;

type TurnEnded = Extract<LiveEvent, { kind: 'turn-ended' }>;

export interface TurnCall {
  readonly name: string;
  readonly outcome: CallEnded['outcome'] | null;
}

// What the model does in the turn that runs now. The stream sends it as a preview that a reconnect
// never replays, and the reply itself always arrives as a message.
export interface TurnPreview {
  readonly turnID: string;
  readonly text: string;
  readonly calls: readonly TurnCall[];
}

// A turn that ended while this page watched, placed after the newest message at its end.
export interface EndedTurn {
  readonly turnID: string;
  readonly outcome: TurnEnded['outcome'];
  readonly calls: readonly TurnCall[];
  readonly afterMessageID: string | null;
}

export interface LiveConversation {
  readonly messages: readonly Message[];
  readonly forgottenIDs: readonly string[];
  readonly turn: TurnPreview | null;
  readonly endedTurns: readonly EndedTurn[];
}

export const emptyLiveConversation: LiveConversation = {
  messages: [],
  forgottenIDs: [],
  turn: null,
  endedTurns: [],
};

export function applyLiveEvent(
  state: LiveConversation,
  event: LiveEvent,
  newestMessageID: string | null,
): LiveConversation {
  return match(event)
    .returnType<LiveConversation>()
    .with({ kind: 'message' }, (received) => ({
      ...state,
      messages: [...state.messages, received.message],
      turn:
        received.message.from === 'assistant' && state.turn !== null
          ? { ...state.turn, text: '' }
          : state.turn,
    }))
    .with({ kind: 'forgotten' }, (forgotten) => ({
      ...state,
      forgottenIDs: [...state.forgottenIDs, forgotten.messageID],
    }))
    .with({ kind: 'turn-started' }, (started) => ({
      ...state,
      turn: { turnID: started.turnID, text: '', calls: [] },
    }))
    .with({ kind: 'delta' }, (delta) => {
      const turn = pickTurn(state.turn, delta.turnID);

      return { ...state, turn: { ...turn, text: turn.text + delta.text } };
    })
    .with({ kind: 'call' }, (call) => {
      const turn = pickTurn(state.turn, call.turnID);

      return {
        ...state,
        turn: { ...turn, calls: [...turn.calls, { name: call.name, outcome: null }] },
      };
    })
    .with({ kind: 'call-ended' }, (ended) => {
      const turn = pickTurn(state.turn, ended.turnID);

      return { ...state, turn: { ...turn, calls: endCall(turn.calls, ended) } };
    })
    .with({ kind: 'turn-ended' }, (ended) => ({
      ...state,
      turn: null,
      endedTurns: [
        ...state.endedTurns,
        {
          turnID: ended.turnID,
          outcome: ended.outcome,
          calls: state.turn?.turnID === ended.turnID ? state.turn.calls : [],
          afterMessageID: newestMessageID,
        },
      ],
    }))
    .with({ kind: 'opened' }, { kind: 'changed' }, () => state)
    .exhaustive();
}

// A stream that opened in the middle of a turn sees no start, so its first event starts the preview.
function pickTurn(turn: TurnPreview | null, turnID: string): TurnPreview {
  return turn?.turnID === turnID ? turn : { turnID, text: '', calls: [] };
}

function endCall(calls: readonly TurnCall[], ended: CallEnded): readonly TurnCall[] {
  const index = calls.findIndex((call) => call.name === ended.name && call.outcome === null);

  return index === -1
    ? [...calls, { name: ended.name, outcome: ended.outcome }]
    : calls.with(index, { name: ended.name, outcome: ended.outcome });
}
