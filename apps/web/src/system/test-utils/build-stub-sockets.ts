import type { InputOf, OperationName, OutputOf, ResultOf } from '@heynixie/contract';
import type { OpenSocket } from '../connections/types.ts';

interface StubSocket<Name extends OperationName> {
  readonly operation: OperationName;
  readonly input: unknown;

  // What the page sent, in order.
  readonly sent: readonly unknown[];
  readonly isClosed: () => boolean;

  // Sends the result of the operation, as nixie does first.
  readonly answer: (result: ResultOf<Name>) => void;

  // Sends that the operation is done with this value.
  readonly accept: (value: OutputOf<Name>) => void;
  readonly push: (data: string | ArrayBuffer) => void;

  // Closes it from the other end. A browser reports 1006 for a request that nixie never answered.
  readonly drop: (code: number) => void;
}

export interface StubSockets<Name extends OperationName> {
  readonly openSocket: OpenSocket;

  // Every socket that the page opened, oldest first.
  readonly opened: readonly StubSocket<Name>[];
}

// Stands in for the browser's WebSocket to nixie, for a page that opens the one operation.
export function buildStubSockets<Name extends OperationName>(): StubSockets<Name> {
  const opened: StubSocket<Name>[] = [];

  return {
    opened,
    openSocket: <Opened extends OperationName>(operation: Opened, input: InputOf<Opened>) => {
      const events = new EventTarget();

      const sent: unknown[] = [];
      const state = { isClosed: false };

      const push = (data: string | ArrayBuffer): void => {
        events.dispatchEvent(new MessageEvent('message', { data }));
      };

      const answer = (result: ResultOf<Name>): void => {
        push(JSON.stringify(result));
      };

      opened.push({
        operation,
        input,
        sent,
        isClosed: () => state.isClosed,
        answer,
        accept: (value) => {
          answer({ kind: 'done', actionID: 'action-stub', value });
        },
        push,
        drop: (code) => {
          state.isClosed = true;

          events.dispatchEvent(new CloseEvent('close', { code }));
        },
      });

      return {
        addEventListener: events.addEventListener.bind(events),
        binaryType: 'blob',
        bufferedAmount: 0,
        close: () => {
          state.isClosed = true;
        },
        send: (data) => {
          sent.push(data);
        },
      };
    },
  };
}
