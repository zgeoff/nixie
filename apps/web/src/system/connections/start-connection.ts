import type { InputOf, OperationName, ResultOf } from '@heynixie/contract';
import { connectionCloseCodes } from '@heynixie/contract';
import { isRecord } from '@zgeoff/std';
import { match } from 'ts-pattern';
import { pickReconnectDelay } from '../live/pick-reconnect-delay.ts';
import { subscribeToBrowserWake } from '../live/subscribe-to-browser-wake.ts';
import type { NixieClient } from '../types.ts';
import type { ConnectionChange, ConnectionEnd, ConnectionSocket } from './types.ts';

export interface ConnectionOptions<Name extends OperationName> {
  readonly operation: Name;
  readonly input: InputOf<Name>;

  // Runs each time the connection opens, drops or ends. Nothing runs after an end or a close.
  readonly onChange: (change: ConnectionChange<Name>) => void;

  // Runs with each message of the feature, which never holds the result of the operation.
  readonly onMessage: (data: string | ArrayBuffer) => void;
}

export interface Connection {
  // False while the connection is not open, and then nothing was sent.
  readonly send: (data: string | Uint8Array<ArrayBuffer>) => boolean;

  // How much of what was sent the browser still holds.
  readonly readWaitingBytes: () => number;
  readonly close: () => void;
}

interface ConnectionState {
  // null while the connection waits to open again, and once it is over
  socket: ConnectionSocket | null;
  isOpen: boolean;
  isOver: boolean;

  // the drops since the connection last stayed open for a while
  drops: number;
  stopTimer: () => void;
}

// A socket can hang for minutes when the network changed under it, and no error tells.
export const openLimitMs = 30_000;

// A connection that nixie closes soon after it opens each time waits longer and longer, because each
// opening runs the operation again.
export const steadyAfterMs = 30_000;

// Opens the live connection of an operation, and opens it again after a drop by running the operation
// again, until it ends or the caller closes it. It stays open while the page is off screen, because a
// call and a wall screen do. It opens again behind a lock too, where nixie says whether it may stay.
export function startConnection<Name extends OperationName>(
  nixie: Pick<NixieClient, 'openSocket' | 'startLastingTimer' | 'sessionSignal'>,
  options: ConnectionOptions<Name>,
): Connection {
  const state: ConnectionState = {
    socket: null,
    isOpen: false,
    isOver: false,
    drops: 0,
    stopTimer: () => {},
  };

  const leaveSocket = (): void => {
    const socket = state.socket;

    state.stopTimer();

    state.socket = null;
    state.isOpen = false;
    socket?.close();
  };

  const stop = (): void => {
    state.isOver = true;

    stopWake();

    nixie.sessionSignal.removeEventListener('abort', handleSessionEnd);

    leaveSocket();
  };

  const end = (reason: ConnectionEnd<Name>): void => {
    stop();

    options.onChange({ kind: 'ended', end: reason });
  };

  const handleSessionEnd = (): void => {
    end({ kind: 'signed-out' });
  };

  const drop = (): void => {
    state.drops += 1;

    leaveSocket();

    state.stopTimer = nixie.startLastingTimer(open, pickReconnectDelay(state.drops));

    options.onChange({ kind: 'waiting' });
  };

  const handleOpening = (data: unknown): void => {
    const result: unknown = JSON.parse(String(data));

    if (!isResult<Name>(result)) {
      drop();
    } else if (result.kind === 'done') {
      state.stopTimer();

      state.isOpen = true;

      state.stopTimer = nixie.startLastingTimer(() => {
        state.drops = 0;
      }, steadyAfterMs);

      options.onChange({ kind: 'open', value: result.value });
    } else if (result.kind === 'stopped') {
      // nixie was on its way down, so the next one answers
      drop();
    } else {
      end({ kind: 'refused', result });
    }
  };

  const open = (): void => {
    // The page took so long to start this that you signed out. The timer lets the caller hold its
    // connection before it hears of the end.
    if (nixie.sessionSignal.aborted) {
      state.stopTimer = nixie.startLastingTimer(handleSessionEnd, 0);

      return;
    }

    const socket = nixie.openSocket(options.operation, options.input);

    // An event of a socket that this connection left says nothing about the one it has now.
    const isCurrent = () => state.socket === socket;

    state.socket = socket;
    socket.binaryType = 'arraybuffer';
    state.stopTimer = nixie.startLastingTimer(drop, openLimitMs);

    socket.addEventListener('message', (event: MessageEvent<unknown>) => {
      const data = event.data;

      if (!isCurrent()) {
        return;
      }

      if (!state.isOpen) {
        handleOpening(data);
      } else if (typeof data === 'string' || data instanceof ArrayBuffer) {
        options.onMessage(data);
      }
    });

    socket.addEventListener('close', (event) => {
      if (!isCurrent()) {
        return;
      }

      const reason = pickConnectionEnd(event.code);

      if (reason === null) {
        drop();
      } else {
        end(reason);
      }
    });
  };

  // A browser that comes back online can hold a dead socket, so it opens a new one at once.
  const stopWake = subscribeToBrowserWake(() => {
    const wasOpen = state.isOpen;

    leaveSocket();
    open();

    if (wasOpen) {
      options.onChange({ kind: 'waiting' });
    }
  });

  // A connection that waits would otherwise open again as whoever signs in next.
  nixie.sessionSignal.addEventListener('abort', handleSessionEnd);

  open();

  return {
    send: (data) => {
      if (!state.isOpen || state.socket === null) {
        return false;
      }

      state.socket.send(data);

      return true;
    },
    readWaitingBytes: () => state.socket?.bufferedAmount ?? 0,
    close: () => {
      if (!state.isOver) {
        stop();
      }
    },
  };
}

// The generated types say what nixie sends, and this checks only that it is a result at all.
function isResult<Name extends OperationName>(value: unknown): value is ResultOf<Name> {
  return isRecord(value) && typeof value['kind'] === 'string';
}

type PlainEnd = Exclude<ConnectionEnd<OperationName>, { kind: 'refused' }>;

// null for a close after which the connection opens again. A page that fell behind joins again, as
// one that lost its network does. The first message says why nixie refused, and ends the connection
// before this code arrives.
function pickConnectionEnd(code: number): PlainEnd | null {
  return match(code)
    .returnType<PlainEnd | null>()
    .with(1000, () => ({ kind: 'finished' }))
    .with(1009, 1011, () => ({ kind: 'failed' }))
    .with(connectionCloseCodes.locked, () => ({ kind: 'locked' }))
    .with(connectionCloseCodes.sessionEnded, () => ({ kind: 'signed-out' }))
    .otherwise(() => null);
}
