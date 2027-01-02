import type { ConnectionHandlers, ConnectionSocket } from '@heynixie/http-surface';
import type { ActionID } from '@heynixie/kernel';
import { ignoreRejection, toTagged } from '@zgeoff/std';
import { buildControlNews, isExpectedStill, writeClosed } from '../control/create-live-desk.ts';
import type { ExpectedWatch, LiveDesk, PageNews } from '../control/types.ts';
import { connectGuest } from '../session/connect-guest.ts';
import { connectDesktop, openWithAction } from '../session/open-desktop.ts';
import type { DesktopPlan } from '../session/open-desktop.ts';
import type { GuestConnection, PreviewSource, ScreenStream } from '../session/types.ts';
import { makeClientMessageFilter } from './make-client-message-filter.ts';
import { makeServerMessageFilter } from './make-server-message-filter.ts';

export interface LiveWatchPlan {
  readonly live: LiveDesk;
  readonly desktop: DesktopPlan;
  readonly now: () => number;
}

export interface WatchRun {
  readonly connectionID: string;
  readonly actionID: string;
}

// Joins a page to the screen of the desktop. Its input passes only while the page holds the desktop.
export function openLiveWatch(
  plan: LiveWatchPlan,
  run: WatchRun,
  socket: ConnectionSocket,
): ConnectionHandlers {
  const live = plan.live;
  const expected = live.expected.get(run.connectionID);

  live.expected.delete(run.connectionID);

  if (expected === undefined || !isExpectedStill(expected, plan.now())) {
    socket.send(JSON.stringify({ kind: 'failed' }));
    socket.close();

    return { receive: () => {}, closed: () => {} };
  }

  if (!expected.preview) {
    return joinScreen(plan, run, socket, expected);
  }

  if (plan.desktop.sandboxes === null) {
    socket.send(JSON.stringify({ kind: 'unavailable' } satisfies PageNews));
    socket.close();

    return { receive: () => {}, closed: () => {} };
  }

  let screen: ConnectionHandlers | null = null;
  let generation = 0;

  const unsubscribe = plan.desktop.previews.subscribe((source) => {
    screen?.closed();
    screen = null;

    if (source === null) {
      socket.send(JSON.stringify({ kind: 'idle' }));
    } else {
      generation += 1;

      const marker = JSON.stringify({ kind: 'preview', generation } satisfies PageNews);

      screen = joinScreen(plan, run, socket, { preview: true, source, marker });
    }
  });

  return {
    receive: (data) => screen?.receive(data),
    closed: () => {
      unsubscribe();
      screen?.closed();
      screen = null;
    },
  };
}

interface ScreenConnection extends AsyncDisposable {
  readonly guest: GuestConnection;
}

type WatchTarget =
  | Extract<ExpectedWatch, { preview: false }>
  | { readonly preview: true; readonly source: PreviewSource; readonly marker: string };

interface WatchState {
  // null until the screen's stream is open
  stream: ScreenStream | null;
  desktop: ScreenConnection | null;
  readonly abort: AbortController;

  // the page's bytes that came before the stream opened
  readonly pending: Uint8Array[];
  pendingBytes: number;

  // Ends once everything the page sent is on its way.
  sending: Promise<void>;
}

// A page sends a few hundred bytes before it hears from the screen, so one that sends more than this
// while the desktop wakes floods nixie.
const MAX_PENDING_BYTES = 64 * 1024;

// The most of the screen's bytes in one message to a page.
const PIECE_BYTES = 512 * 1024;

function joinScreen(
  plan: LiveWatchPlan,
  run: WatchRun,
  socket: ConnectionSocket,
  target: WatchTarget,
): ConnectionHandlers {
  const live = plan.live;

  const canInput = (): boolean =>
    !target.preview && live.holder?.connectionID === run.connectionID && live.holder.hasInput;

  let waitingForEcho = target.preview;
  const serverFilter = makeServerMessageFilter({ canInput });
  const filter = makeClientMessageFilter({ canInput, readPixelBits: serverFilter.readPixelBits });

  const state: WatchState = {
    stream: null,
    desktop: null,
    abort: new AbortController(),
    pending: [],
    pendingBytes: 0,
    sending: Promise.resolve(),
  };

  const tell = (news: PageNews): void => {
    socket.send(JSON.stringify(news));
  };

  const fail = (): void => {
    if (state.abort.signal.aborted) {
      return;
    }

    tell({ kind: 'failed' });

    socket.close();
  };

  // One after another, because a send waits, and the screen reads one row of bytes.
  const send = (stream: ScreenStream, messages: readonly Uint8Array[]): Promise<void> => {
    state.sending = sendAfter(state.sending, { stream, messages, onFailed: fail });

    return state.sending;
  };

  const start = async (): Promise<void> => {
    if (!target.preview) {
      live.opening.add(run.connectionID);
    }

    try {
      const desktop = target.preview
        ? await connectPreview(plan, target.source, state.abort.signal)
        : await readWatchedDesktop(plan, run, target, state.abort.signal);

      if (desktop === null) {
        tell({ kind: 'moving' });

        socket.close();

        return;
      }

      if (state.abort.signal.aborted) {
        await desktop[Symbol.asyncDispose]();

        return;
      }

      state.desktop = desktop;

      if (target.preview) {
        socket.send(target.marker);
      }

      const stream = await desktop.guest.watch({
        onBytes: (bytes) => {
          if (state.abort.signal.aborted) {
            return;
          }

          const result = serverFilter.push(bytes);

          for (const message of result.forward) {
            for (let from = 0; from < message.byteLength; from += PIECE_BYTES) {
              socket.send(message.subarray(from, from + PIECE_BYTES));
            }
          }

          // Clipboard text could be among bytes that nothing frames.
          if (result.isMalformed) {
            fail();
          }
        },
        onEnded: fail,
      });

      // The page closed while the screen opened.
      if (state.abort.signal.aborted) {
        stream.stop();

        return;
      }

      state.stream = stream;

      if (!target.preview) {
        live.watches.set(run.connectionID, {
          guest: desktop.guest,
          releaseInput: () => send(stream, filter.collectReleases()),
          tell,
          usedSeq: target.usedSeq,
        });

        live.opening.delete(run.connectionID);

        tell(buildControlNews(live, run.connectionID));
      }

      state.pendingBytes = 0;

      await send(stream, state.pending.splice(0));
    } catch {
      if (!state.abort.signal.aborted) {
        fail();
      }
    } finally {
      if (!target.preview) {
        live.opening.delete(run.connectionID);
      }
    }
  };

  ignoreRejection(start(), 'a start that failed told the page');

  return {
    receive: (data) => {
      // The previous viewer can still have bytes in flight until the page echoes the new marker.
      if (target.preview && waitingForEcho) {
        waitingForEcho = data !== target.marker;

        return;
      }

      // A page says all it has to say in the screen's own bytes.
      if (typeof data === 'string') {
        socket.close();

        return;
      }

      if (state.stream === null) {
        state.pendingBytes += data.byteLength;

        if (state.pendingBytes > MAX_PENDING_BYTES) {
          socket.close();

          return;
        }
      }

      const result = filter.push(data);

      if (result.isInput && live.holder !== null) {
        live.holder.lastInputAtMs = plan.now();
      }

      if (state.stream === null) {
        state.pending.push(...result.forward);
      } else {
        ignoreRejection(send(state.stream, result.forward), 'a send that failed told the page');
      }

      if (result.isMalformed) {
        socket.close();
      }
    },
    closed: () => {
      if (target.preview) {
        state.abort.abort();
        state.stream?.stop();

        if (state.desktop !== null) {
          ignoreRejection(state.desktop[Symbol.asyncDispose](), 'the preview connection has ended');
        }

        return;
      }

      writeClosed(live, run.connectionID, plan.now());

      // Once the stream is open, the desktop has to stay reachable for the releases.
      if (state.stream === null) {
        state.abort.abort();
      }

      ignoreRejection(
        endWatch(plan, state, filter.collectReleases()),
        'the desktop is gone already',
      );
    },
  };
}

interface PageSend {
  readonly stream: ScreenStream;
  readonly messages: readonly Uint8Array[];
  readonly onFailed: () => void;
}

// Never rejects, so the next send always gets its turn.
async function sendAfter(before: Promise<void>, sent: PageSend): Promise<void> {
  await before;

  try {
    for (const message of sent.messages) {
      await sent.stream.send(message);
    }
  } catch {
    // The stream no longer reaches the desktop.
    sent.onFailed();
  }
}

async function connectPreview(
  plan: LiveWatchPlan,
  source: PreviewSource,
  signal: AbortSignal,
): Promise<ScreenConnection> {
  const guest = await connectGuest(source.sandbox, {
    hello: source.hello,
    pageChecks: plan.desktop.pageChecks,
    signal,
  });

  return { guest, [Symbol.asyncDispose]: guest.close };
}

// Null while the desktop moves to a new version.
async function readWatchedDesktop(
  plan: LiveWatchPlan,
  run: WatchRun,
  expected: Extract<ExpectedWatch, { preview: false }>,
  signal: AbortSignal,
): Promise<ScreenConnection | null> {
  const sandbox = await openWithAction(plan.desktop, toTagged<ActionID>(run.actionID), signal);

  return sandbox === null
    ? null
    : connectDesktop(plan.desktop, sandbox, {
        facts: expected.facts,
        signal,

        // The next act or the worker notes that the sites are clear.
        onCleared: () => Promise.resolve(),
      });
}

// Lifts what the page still presses, so no key stays down on a desktop that nobody holds.
async function endWatch(
  plan: LiveWatchPlan,
  state: WatchState,
  releases: readonly Uint8Array[],
): Promise<void> {
  const stream = state.stream;

  try {
    if (stream !== null) {
      await sendAfter(state.sending, { stream, messages: releases, onFailed: () => {} });

      stream.stop();

      const live = plan.live;
      const acts = plan.desktop.acts;

      if (
        live.watches.size === 0 &&
        live.pendingConnection === null &&
        (acts.open > 0 || acts.pendingPageActionID !== null)
      ) {
        live.pendingConnection = state.desktop;
        state.desktop = null;
      }
    }
  } finally {
    await state.desktop?.[Symbol.asyncDispose]();
  }
}
