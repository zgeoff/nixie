import {
  CONNECT_ARGV,
  MAX_FRAME_BYTES,
  PREVIEW_ARGV,
  encodeMessage,
  encodeScreenBytes,
  fromGuestMessage,
  parseFrame,
} from '@heynixie/computer-wire';
import type {
  FromGuest,
  GuestQuestion,
  GuestReply,
  Hello,
  NixieAnswer,
  ToGuest,
} from '@heynixie/computer-wire';
import type { ExecStream, Guest } from '@heynixie/sandbox';
import { ignoreRejection, toSettledResult } from '@zgeoff/std';
import { match } from 'ts-pattern';
import type { PageChecks } from '../types.ts';
import type { AskOptions, GuestConnection, ScreenListener } from './types.ts';

export interface ConnectOptions {
  readonly helloSignal?: AbortSignal;
  readonly hello: Omit<Hello, 'kind'>;
  readonly pageChecks: Pick<PageChecks, 'findRequestRefusal'>;
  readonly signal?: AbortSignal;
}

interface OpenAsk {
  // the page that the ask acts on, or null for one on no page
  readonly page: string | null;
  readonly reply: PromiseWithResolvers<GuestReply>;
  readonly openFill: AskOptions['openFill'];
  readonly checkDownload: AskOptions['checkDownload'];

  // of the page that a fill typed into
  readonly left: PromiseWithResolvers<void>;
  readonly secretGone: PromiseWithResolvers<void>;
}

interface ConnectionState {
  readonly stream: ExecStream;
  readonly options: ConnectOptions;
  readonly ready: PromiseWithResolvers<Extract<FromGuest, { kind: 'ready' }>>;
  readonly asks: Map<number, OpenAsk>;

  // by its page, each fill that may still have news after the reply
  readonly fills: Map<string, OpenAsk>;
  nextID: number;
  interruptsOpen: boolean;
  screen: ScreenListener | null;
}

// Starts the guest when none runs, and says hello. A lost connection rejects each open ask, so its
// caller knows that nobody can tell what came of it.
export async function connectGuest(
  sandbox: Pick<Guest, 'spawn'>,
  options: ConnectOptions,
): Promise<GuestConnection> {
  const hello = options.helloSignal ?? options.signal;

  hello?.throwIfAborted();
  const argv = options.hello.previewGuest === undefined ? CONNECT_ARGV : PREVIEW_ARGV;

  const stream = await sandbox.spawn({ argv, maxMessageBytes: MAX_FRAME_BYTES });

  const state: ConnectionState = {
    stream,
    options,
    ready: Promise.withResolvers(),
    asks: new Map(),
    fills: new Map(),
    nextID: 1,
    interruptsOpen: false,
    screen: null,
  };

  const ended = readMessages(state);

  const onAbort = (): void => {
    state.ready.reject(hello?.reason);
  };

  hello?.addEventListener('abort', onAbort, { once: true });

  try {
    if (hello?.aborted === true) {
      onAbort();
    } else {
      await Promise.race([
        state.ready.promise,
        sendMessage(state, { kind: 'hello', ...options.hello }),
      ]);
    }

    const ready = await state.ready.promise;

    state.interruptsOpen = ready.interruptsOpen === true;

    return {
      guest: ready.guest,
      isNewDisk: ready.isNewDisk,
      checksDownloads: ready.checksDownloads === true,
      readsReceipts: ready.readsReceipts === true,
      ask: (ask, askOptions) => sendAsk(state, ask, askOptions),
      watch: async (listener) => {
        state.screen = listener;

        await sendMessage(state, { kind: 'watch' });

        return {
          send: (bytes) => stream.send(encodeScreenBytes(bytes)),
          stop: () => {
            state.screen = null;

            ignoreRejection(
              sendMessage(state, { kind: 'unwatch' }),
              'a lost connection watches nothing',
            );
          },
        };
      },
      ended,
      close: async () => {
        await stream.stop();
      },
    };
  } catch (error) {
    await stream.stop();

    throw error;
  } finally {
    hello?.removeEventListener('abort', onAbort);
  }
}

const LOST = 'the program on the desktop stopped answering';

// Never rejects. It ends when the connection does.
async function readMessages(state: ConnectionState): Promise<void> {
  let cause: unknown = null;

  try {
    for await (const bytes of state.stream.messages) {
      const frame = parseFrame(bytes, fromGuestMessage);

      if (frame.kind === 'screen') {
        state.screen?.onBytes(frame.bytes);
      } else {
        hearMessage(state, frame.message);
      }
    }
  } catch (error) {
    // Nothing more comes from a stream that broke, or from a guest that says what nixie can't read.
    cause = error;

    await state.stream.stop();
  }

  const lost = new Error(LOST, { cause });

  state.ready.reject(lost);

  ignoreRejection(state.ready.promise, 'whoever waits for it has it already');

  for (const open of [...state.asks.values(), ...state.fills.values()]) {
    open.reply.reject(lost);

    // The guest is gone, and its pages with it.
    open.left.resolve();
    open.secretGone.resolve();
  }

  state.asks.clear();
  state.fills.clear();
  state.screen?.onEnded();
  state.screen = null;
}

function hearMessage(state: ConnectionState, message: FromGuest): void {
  match(message)
    .with({ kind: 'ready' }, (ready) => {
      state.ready.resolve(ready);
    })
    .with({ kind: 'reply' }, (replied) => {
      state.asks.get(replied.id)?.reply.resolve(replied.reply);
    })
    .with({ kind: 'question' }, (asked) => {
      ignoreRejection(
        sendAnswer(state, asked.id, asked.question),
        'a lost connection rejects each open ask',
      );
    })
    .with({ kind: 'fill-news' }, (heard) => {
      const page = nameTabPage(heard);
      const fill = state.fills.get(page);

      if (heard.news === 'left') {
        fill?.left.resolve();
        fill?.secretGone.resolve();
        state.fills.delete(page);
      } else {
        fill?.secretGone.resolve();
      }
    })
    .with({ kind: 'watch-ended' }, () => {
      state.screen?.onEnded();
      state.screen = null;
    })
    .exhaustive();
}

async function sendAnswer(
  state: ConnectionState,
  id: number,
  question: GuestQuestion,
): Promise<void> {
  if (question.kind === 'check-download') {
    const check = state.asks.get(question.ask)?.checkDownload;
    const result = check === undefined ? null : await toSettledResult(check(question.origin));
    const allowed = result?.status === 'fulfilled' && result.value;

    await sendMessage(state, { kind: 'answer', id, answer: { kind: 'check-download', allowed } });

    return;
  }

  const answer: NixieAnswer =
    question.kind === 'check-request'
      ? {
          kind: 'check-request',
          refusal: state.options.pageChecks.findRequestRefusal({
            url: question.url,
            text: question.text,
          }),
        }
      : { kind: 'open-fill', values: await openFill(state, question) };

  await sendMessage(state, { kind: 'answer', id, answer });
}

function sendMessage(state: ConnectionState, message: ToGuest): Promise<void> {
  return state.stream.send(encodeMessage(message));
}

// Null for a fill that nobody waits for, and for one whose opening failed.
async function openFill(
  state: ConnectionState,
  question: Extract<GuestQuestion, { kind: 'open-fill' }>,
): Promise<{ control: string; value: string }[] | null> {
  const open = state.asks.get(question.ask);

  if (open?.openFill === undefined || open.page === null) {
    return null;
  }

  state.fills.set(open.page, open);

  try {
    const values = await open.openFill({
      origin: question.origin,
      ...(question.submitPostsTo === undefined ? {} : { submitPostsTo: question.submitPostsTo }),
      controls: question.controls,
      left: open.left.promise,
      secretGone: open.secretGone.promise,
    });

    return values === null ? null : [...values];
  } catch (error) {
    open.reply.reject(error);

    return null;
  }
}

interface TabPage {
  readonly tab: string;
  readonly page: number;
}

function nameTabPage(shown: TabPage): string {
  return `${shown.tab}.${String(shown.page)}`;
}

async function sendAsk(
  state: ConnectionState,
  ask: Extract<ToGuest, { kind: 'ask' }>['ask'],
  options: AskOptions,
): Promise<GuestReply> {
  options.signal.throwIfAborted();

  const id = state.nextID;

  state.nextID += 1;

  const open: OpenAsk = {
    page: 'page' in ask ? nameTabPage(ask) : null,
    reply: Promise.withResolvers(),
    openFill: options.openFill,
    checkDownload: options.checkDownload,
    left: Promise.withResolvers(),
    secretGone: Promise.withResolvers(),
  };

  const onAbort = (): void => {
    // A bridge can be stopped as soon as this ask ends. Wait for the guest to
    // receive the interruption and finish the tab before letting that happen.
    if (ask.kind === 'open' && state.interruptsOpen && options.signal.reason === 'take-over') {
      void interruptOpen();

      return;
    }

    open.reply.reject(options.signal.reason);

    ignoreRejection(sendMessage(state, { kind: 'give-up', id }), 'a lost connection asks nothing');
  };

  // The ask signal has already fired. The connection still has its original attempt deadline.
  const deadline = state.options.signal;

  const stopWaiting = (): void => {
    open.reply.reject(deadline?.reason);
  };

  const interruptOpen = async (): Promise<void> => {
    try {
      deadline?.throwIfAborted();
      deadline?.addEventListener('abort', stopWaiting, { once: true });

      await sendMessage(state, { kind: 'give-up', id, reason: 'take-over' });
    } catch (error) {
      open.reply.reject(error);
    }
  };

  state.asks.set(id, open);
  options.signal.addEventListener('abort', onAbort, { once: true });

  try {
    // Observe the reply immediately. The write can stall even after the guest hears it.
    await Promise.race([open.reply.promise, sendMessage(state, { kind: 'ask', id, ask })]);

    const reply = await open.reply.promise;

    if (reply.kind === 'stopped') {
      options.signal.throwIfAborted();
    }

    return reply;
  } finally {
    deadline?.removeEventListener('abort', stopWaiting);
    options.signal.removeEventListener('abort', onAbort);
    state.asks.delete(id);
  }
}
