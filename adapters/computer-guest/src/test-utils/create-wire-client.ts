import type {
  FromGuest,
  GuestAsk,
  GuestQuestion,
  GuestReply,
  NixieAnswer,
  ToGuest,
} from '@heynixie/computer-wire';
import {
  MAX_FRAME_BYTES,
  encodeMessage,
  encodeScreenBytes,
  fromGuestMessage,
  parseFrame,
} from '@heynixie/computer-wire';
import { encodeFrame, makeFrameDecoder } from '@heynixie/wire';
import { waitFor } from '@zgeoff/testing';

export type AnswerQuestion = (question: GuestQuestion) => NixieAnswer | null;

export interface WireClient {
  // every message the guest sent, in order
  readonly messages: readonly FromGuest[];
  readonly screen: readonly Uint8Array[];
  readonly receive: (chunk: Uint8Array) => void;
  readonly send: (message: ToGuest) => void;
  readonly sendScreen: (bytes: Uint8Array) => void;

  // says hello, and resolves with the guest's answer
  readonly greet: (
    nixie?: string,
    firstTab?: number,
  ) => Promise<Extract<FromGuest, { kind: 'ready' }>>;
  readonly startAsk: (ask: GuestAsk) => number;
  readonly readReply: (id: number) => Promise<GuestReply>;
  readonly ask: (ask: GuestAsk) => Promise<GuestReply>;
}

// nixie's side of one connection to the guest, over whatever carries its bytes.
export function createWireClient(
  write: (bytes: Uint8Array) => void,
  answerQuestion: AnswerQuestion = answerNothing,
): WireClient {
  const messages: FromGuest[] = [];
  const screen: Uint8Array[] = [];
  const decode = makeFrameDecoder(MAX_FRAME_BYTES);
  const state = { lastID: 0 };

  const send = (message: ToGuest): void => {
    write(encodeFrame(encodeMessage(message)));
  };

  const startAsk = (ask: GuestAsk): number => {
    state.lastID += 1;

    send({ kind: 'ask', id: state.lastID, ask });

    return state.lastID;
  };

  const readReply = (id: number): Promise<GuestReply> =>
    waitFor(
      () => {
        const found = messages.find((message) => message.kind === 'reply' && message.id === id);

        if (found?.kind !== 'reply') {
          throw new Error(`no reply to ${String(id)} yet`);
        }

        return found.reply;
      },
      { timeoutMs: 14_000 },
    );

  return {
    messages,
    screen,
    receive: (chunk) => {
      for (const frame of decode(chunk)) {
        const parsed = parseFrame(frame, fromGuestMessage);

        if (parsed.kind === 'screen') {
          screen.push(parsed.bytes);
          continue;
        }

        messages.push(parsed.message);

        if (parsed.message.kind === 'question') {
          const answer = answerQuestion(parsed.message.question);

          if (answer !== null) {
            send({ kind: 'answer', id: parsed.message.id, answer });
          }
        }
      }
    },
    send,
    sendScreen: (bytes) => {
      write(encodeFrame(encodeScreenBytes(bytes)));
    },
    greet: (nixie = 'nixie-one', firstTab = 1) => {
      send({ kind: 'hello', nixie, timeZone: 'Pacific/Auckland', locale: 'en-NZ', firstTab });

      return waitFor(
        () => {
          const ready = messages.find((message) => message.kind === 'ready');

          if (ready?.kind !== 'ready') {
            throw new Error('the guest is not ready yet');
          }

          return ready;
        },
        { timeoutMs: 14_000 },
      );
    },
    startAsk,
    readReply,
    ask: (ask) => readReply(startAsk(ask)),
  };
}

function answerNothing(): null {
  return null;
}
