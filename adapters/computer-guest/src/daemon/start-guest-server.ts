import { rm } from 'node:fs/promises';
import type { Server, Socket } from 'node:net';
import { createServer } from 'node:net';
import type { FromGuest, GuestAsk, GuestReply, Hello, ToGuest } from '@heynixie/computer-wire';
import {
  MAX_FRAME_BYTES,
  encodeMessage,
  encodeScreenBytes,
  parseFrame,
  toGuestMessage,
} from '@heynixie/computer-wire';
import { encodeFrame, makeFrameDecoder } from '@heynixie/wire';
import type { Clock } from '@zgeoff/std';
import { ignoreRejection, toSettledResult } from '@zgeoff/std';
import { match } from 'ts-pattern';
import type { Questions } from './create-questions.ts';
import { createQuestions } from './create-questions.ts';
import type { ScreenWatch } from './create-screen-watch.ts';
import { createScreenWatch } from './create-screen-watch.ts';
import { createTurns } from './create-turns.ts';
import type { CheckedRequest, Desk, DeskStart } from './types.ts';

export interface GuestServerOptions {
  // in a folder that only root opens
  readonly socketPath: string;

  // names this guest, so that nixie knows the tabs of an earlier one are closed
  readonly guestID: string;

  // how long the guest runs on with nobody connected
  readonly idleMs: number;
  readonly clock: Clock;
  readonly log: (line: string) => void;

  // true once for each disk
  readonly takeIsNewDisk: () => Promise<boolean>;

  // how many processes the kernel has stopped for memory since the sandbox started
  readonly readMemoryKills: () => Promise<number>;

  // makes the desktop's hands, once the first hello says which nixie this guest works for
  readonly openDesk: (start: DeskStart) => Desk;

  // Called once, after the browser has closed. It stops everything else that can still write to the
  // disk.
  readonly stopDesktop: () => Promise<void>;

  // Called once, after all of it. The connections close only then, so that a bridge knows when the
  // next guest can start.
  readonly onEnded: () => void;
}

export interface GuestServer {
  // ends in order, and resolves once the browser has closed
  readonly stop: () => Promise<void>;
}

interface Connection {
  readonly socket: Socket;
  readonly questions: Questions;
  readonly watch: ScreenWatch;
  readonly asks: Map<number, AbortController>;
  isGreeted: boolean;
}

interface NumberedAsk {
  readonly id: number;
  readonly ask: GuestAsk;
}

interface OpenedDesk {
  readonly nixie: string;
  readonly desk: Desk;
}

interface AskTurn {
  readonly desk: Desk;
  readonly signal: AbortSignal;
}

interface LastAsk {
  readonly socket: Socket;
  readonly id: number;
}

const LAST_REPLY_LIMIT_MS = 2000;

// how long an ask that was given up gets to stop
const STOP_LIMIT_MS = 10_000;

// how long the browser gets to write its sign-ins down and close
const CLOSE_LIMIT_MS = 5000;

const FAILED_REPLY = {
  kind: 'stopped',
  reason: 'failed',
  mayHaveActed: true,
  front: null,
} as const satisfies GuestReply;

// A take-over, a hand-back or the end goes on whatever the kernel stopped meanwhile.
const HOLD_ASKS: ReadonlySet<GuestAsk['kind']> = new Set(['take-over', 'hand-back', 'end']);

// Serves the desktop to every bridge that connects. One ask runs at a time, whichever connection it
// came from, and the screen of each watcher goes on meanwhile.
export async function startGuestServer(options: GuestServerOptions): Promise<GuestServer> {
  // in the order they said hello
  const connections = new Set<Connection>();
  const sockets = new Set<Socket>();
  const previews = new Set<Socket>();

  const turns = createTurns();
  const state: { opened: OpenedDesk | null } = { opened: null };

  const ending: { done: Promise<void> | null; lastAsk: LastAsk | null } = {
    done: null,
    lastAsk: null,
  };

  const idle = { cancel: (): void => {} };

  const stop = (): Promise<void> => {
    ending.done ??= runEnd();

    return ending.done;
  };

  const runEnd = async (): Promise<void> => {
    idle.cancel();
    server.close();

    await rm(options.socketPath, { force: true });

    for (const connection of connections) {
      closeAsks(connection);

      connection.watch.close();
    }

    // each part stops whatever became of the one before it
    const stops = [await toSettledResult(stopDesk()), await toSettledResult(options.stopDesktop())];
    const hasFailed = stops.some((stopped) => stopped.status === 'rejected');

    if (hasFailed) {
      options.log('a part of the desktop did not stop in order');
    }

    if (ending.lastAsk !== null) {
      const reply: GuestReply = hasFailed ? FAILED_REPLY : { kind: 'done' };

      await sendLastReply(ending.lastAsk, reply);
    }

    options.onEnded();

    for (const socket of sockets) {
      socket.destroy();
    }
  };

  const startIdleWait = (): void => {
    idle.cancel();

    if (sockets.size > 0 || ending.done !== null) {
      return;
    }

    idle.cancel = options.clock.schedule(() => {
      options.log('nobody is connected any more');

      ignoreRejection(stop(), 'the exit follows whatever failed');
    }, options.idleMs);
  };

  // The connection that spoke last is the likeliest to answer. With nobody to ask, nothing may go.
  const checkRequest = async (request: CheckedRequest): Promise<string | null> => {
    const asked = [...connections].at(-1);

    const answer = await asked?.questions.ask({ kind: 'check-request', ...request });

    return answer === null || answer === undefined
      ? 'nixie is not connected to check the request'
      : answer.refusal;
  };

  const greet = async (connection: Connection, hello: Hello): Promise<void> => {
    if (hello.previewGuest !== undefined) {
      if (
        state.opened?.nixie !== hello.nixie ||
        options.guestID !== hello.previewGuest ||
        connections.size === 0 ||
        ending.done !== null
      ) {
        connection.socket.destroy();

        return;
      }

      previews.add(connection.socket);

      connection.isGreeted = true;

      sendMessage(connection.socket, { kind: 'ready', guest: options.guestID, isNewDisk: false });

      return;
    }

    if (state.opened !== null && state.opened.nixie !== hello.nixie) {
      options.log('another nixie connected');

      await stop();

      return;
    }

    state.opened ??= {
      nixie: hello.nixie,
      desk: options.openDesk({
        hello,
        checkRequest,
        sendNews: (news) => {
          for (const each of connections) {
            sendMessage(each.socket, { kind: 'fill-news', ...news });
          }
        },
      }),
    };

    connection.isGreeted = true;

    const isNewDisk = await options.takeIsNewDisk();

    sendMessage(connection.socket, {
      kind: 'ready',
      guest: options.guestID,
      isNewDisk,
      checksDownloads: true,
      readsReceipts: true,
      interruptsOpen: true,
    });

    // nixie answers no question before it hears that the guest is ready
    if (sockets.has(connection.socket)) {
      connections.add(connection);
    }
  };

  const greetOrClose = async (connection: Connection, hello: Hello): Promise<void> => {
    try {
      await greet(connection, hello);
    } catch (error) {
      connection.socket.destroy();
      throw error;
    }
  };

  const runAsk = async (connection: Connection, asked: NumberedAsk): Promise<void> => {
    const id = asked.id;

    const controller = new AbortController();

    connection.asks.set(id, controller);

    const reply = await turns.runInTurn(async () => {
      const answered = await answerAsk(connection, asked, controller.signal);

      // nixie copies the disk or stops the computer once it hears back, so its reply comes last. The
      // end begins within this turn, so no ask that waits behind it runs.
      if (asked.ask.kind === 'end') {
        ending.lastAsk ??= { socket: connection.socket, id };

        ignoreRejection(stop(), 'the exit follows whatever failed');
      }

      return answered;
    });

    connection.asks.delete(id);

    if (asked.ask.kind === 'end') {
      return;
    }

    if (controller.signal.reason === 'take-over') {
      sendMessage(connection.socket, { kind: 'reply', id, reply: reply ?? FAILED_REPLY });
    } else if (reply === null && ending.done !== null) {
      sendMessage(connection.socket, {
        kind: 'reply',
        id,
        reply: { ...FAILED_REPLY, mayHaveActed: false },
      });
    } else if (reply !== null && !controller.signal.aborted) {
      sendMessage(connection.socket, { kind: 'reply', id, reply });
    }
  };

  const sendLastReply = async (last: LastAsk, reply: GuestReply): Promise<void> => {
    const sent = Promise.withResolvers<void>();
    const frame = encodeFrame(encodeMessage({ kind: 'reply', id: last.id, reply }));

    last.socket.once('close', sent.resolve);

    last.socket.write(frame, () => {
      sent.resolve();
    });

    // a bridge that reads nothing any more must not keep the guest
    await Promise.race([sent.promise, options.clock.sleep(LAST_REPLY_LIMIT_MS)]);
  };

  // Null for an ask that nobody waits for by the time its turn comes.
  const answerAsk = async (
    connection: Connection,
    asked: NumberedAsk,
    signal: AbortSignal,
  ): Promise<GuestReply | null> => {
    const desk = state.opened?.desk;

    if (signal.aborted || desk === undefined || ending.done !== null) {
      return null;
    }

    const limit = startStopLimit(signal);

    try {
      const killsBefore = await options.readMemoryKills();
      const reply = await answerOnDesk(connection, asked, { desk, signal });
      const killsAfter = await options.readMemoryKills();

      return killsAfter > killsBefore && !HOLD_ASKS.has(asked.ask.kind)
        ? { ...FAILED_REPLY, reason: 'out-of-memory' }
        : reply;
    } finally {
      limit.cancel();
    }
  };

  // Ends the guest when the ask that runs doesn't stop once it is given up, because every other ask
  // waits behind it. The next connection starts a new guest.
  const startStopLimit = (signal: AbortSignal): { readonly cancel: () => void } => {
    const wait = { cancel: (): void => {} };

    const startWait = (): void => {
      wait.cancel = options.clock.schedule(() => {
        options.log('an ask did not stop after it was given up');

        ignoreRejection(stop(), 'the exit follows whatever failed');
      }, STOP_LIMIT_MS);
    };

    signal.addEventListener('abort', startWait);

    return {
      cancel: () => {
        signal.removeEventListener('abort', startWait);
        wait.cancel();
      },
    };
  };

  // A browser that doesn't close in time is killed with the rest of the desktop.
  const stopDesk = async (): Promise<void> => {
    const late = Promise.withResolvers<never>();

    const cancel = options.clock.schedule(() => {
      late.reject(new Error('the browser did not close in time'));
    }, CLOSE_LIMIT_MS);

    try {
      await Promise.race([state.opened?.desk.stop(), late.promise]);
    } finally {
      cancel();
    }
  };

  const answerOnDesk = async (
    connection: Connection,
    asked: NumberedAsk,
    turn: AskTurn,
  ): Promise<GuestReply> => {
    try {
      const reply = await turn.desk.answer(asked.ask, {
        signal: turn.signal,
        checkDownload: async (origin) => {
          const answer = await connection.questions.ask({
            kind: 'check-download',
            ask: asked.id,
            origin,
          });

          return answer?.allowed === true;
        },
        openFill: async (found) => {
          const answer = await connection.questions.ask({
            kind: 'open-fill',
            ask: asked.id,
            ...found,
          });

          return answer?.values ?? null;
        },
      });

      if (asked.ask.kind === 'hand-back') {
        for (const each of connections) {
          each.watch.flush();
        }
      }

      return reply;
    } catch (error) {
      // The message of a browser error can hold what a page says, so the log gets the name alone.
      options.log(`${asked.ask.kind} failed: ${error instanceof Error ? error.name : 'unknown'}`);

      return FAILED_REPLY;
    }
  };

  const takeMessage = (connection: Connection, message: ToGuest): void => {
    if (message.kind === 'hello') {
      if (!connection.isGreeted) {
        ignoreRejection(
          greetOrClose(connection, message),
          'a bridge tries again when its socket closes',
        );
      }

      return;
    }

    if (
      !connection.isGreeted ||
      (previews.has(connection.socket) && message.kind !== 'watch' && message.kind !== 'unwatch')
    ) {
      connection.socket.destroy();

      return;
    }

    match(message)
      .with({ kind: 'ask' }, (asked) => {
        ignoreRejection(runAsk(connection, asked), 'a failed ask has its own reply');
      })
      .with({ kind: 'give-up' }, (given) => {
        connection.asks.get(given.id)?.abort(given.reason);
      })
      .with({ kind: 'answer' }, (told) => {
        connection.questions.settle(told.id, told.answer);
      })
      .with({ kind: 'watch' }, () => {
        ignoreRejection(connection.watch.open(), 'a watch that fails to open says that it ended');
      })
      .with({ kind: 'unwatch' }, () => {
        connection.watch.close();
      })
      .exhaustive();
  };

  const accept = (socket: Socket): void => {
    const connection: Connection = {
      socket,
      asks: new Map(),
      isGreeted: false,
      questions: createQuestions((message) => {
        sendMessage(socket, message);
      }),
      watch: createScreenWatch({
        openScreen: (events) =>
          state.opened === null
            ? Promise.reject(new Error('no desk is open'))
            : state.opened.desk.openScreen(events),
        onBytes: (bytes) => {
          sendFrame(socket, encodeScreenBytes(bytes));
        },
        onEnd: () => {
          sendMessage(socket, { kind: 'watch-ended' });
        },
      }),
    };

    const decode = makeFrameDecoder(MAX_FRAME_BYTES);

    sockets.add(socket);
    idle.cancel();

    socket.on('data', (chunk: Buffer) => {
      try {
        for (const frame of decode(chunk)) {
          const parsed = parseFrame(frame, toGuestMessage);

          if (parsed.kind === 'screen') {
            connection.watch.write(parsed.bytes);
          } else {
            takeMessage(connection, parsed.message);
          }
        }
      } catch {
        options.log('a connection sent a frame that cannot be read');
        socket.destroy();
      }
    });

    socket.on('error', () => {
      socket.destroy();
    });

    socket.on('close', () => {
      previews.delete(socket);
      sockets.delete(socket);

      if (connections.delete(connection) && connections.size === 0) {
        for (const preview of previews) {
          preview.destroy();
        }
      }

      closeAsks(connection);

      connection.watch.close();

      startIdleWait();
    });
  };

  const server = createServer(accept);

  await listen(server, options.socketPath);

  startIdleWait();

  return { stop };
}

function closeAsks(connection: Connection): void {
  connection.questions.close();

  for (const controller of connection.asks.values()) {
    controller.abort();
  }
}

function sendMessage(socket: Socket, message: FromGuest): void {
  sendFrame(socket, encodeMessage(message));
}

function sendFrame(socket: Socket, content: Uint8Array): void {
  if (socket.writable) {
    socket.write(encodeFrame(content));
  }
}

function listen(server: Server, path: string): Promise<void> {
  const listening = Promise.withResolvers<void>();

  server.once('error', listening.reject);

  server.listen(path, () => {
    listening.resolve();
  });

  return listening.promise;
}
