import type { Clock, NetworkSocket } from '@heynixie/kernel';
import { match } from 'ts-pattern';
import { CLEAR_LIMIT_MS, FRAME_BYTES, SETTLE_LIMIT_MS, SOUND_FORMAT } from './constants.ts';
import { createEventStream } from './create-event-stream.ts';
import { createTurns } from './create-turns.ts';
import { parseServiceEvent } from './parse-service-event.ts';
import type { ServiceEvent } from './parse-service-event.ts';
import { startLimit } from './start-limit.ts';
import type { Limit } from './start-limit.ts';
import type { GrokEvent, GrokOpening, GrokRequest, GrokSession } from './types.ts';

interface SessionOptions {
  readonly socket: NetworkSocket;
  readonly opening: GrokOpening;
  readonly clock: Pick<Clock, 'sleep'>;
}

interface SpeechEnding {
  readonly isCutShort: boolean;
}

// The reply that the service sends or the browser plays.
interface Reply {
  // Of the service, or null between replies.
  id: string | null;

  // Counts up, and is what the browser knows a reply by.
  number: number;
  isPlaying: boolean;

  // The service has sent all of it.
  isFinished: boolean;
  transcript: string;
  requests: GrokRequest[];
}

// What the record says of sound that the service gave no words for.
const NO_TRANSCRIPT = '[Transcript unavailable]';

const REPLY_PARTS: ReadonlySet<string> = new Set([
  'response.output_audio.delta',
  'response.output_audio_transcript.done',
  'response.function_call_arguments.done',
]);

// Takes over a socket, and resolves once the service is ready to hear.
export async function openGrokSession(options: SessionOptions): Promise<GrokSession> {
  const socket = options.socket;
  const opening = options.opening;
  const stream = createEventStream<GrokEvent>();
  const ready = Promise.withResolvers<undefined>();

  const over = new AbortController();

  const startTimer = (limitMs: number, work: () => void): Limit =>
    startLimit(options.clock, { limitMs, over: over.signal }, work);

  let isReady = false;

  const reply: Reply = {
    id: null,
    number: 0,
    isPlaying: false,
    isFinished: false,
    transcript: '',
    requests: [],
  };

  // The items of the reply's sound, which an interruption takes out of what the model remembers.
  const soundItems = new Set<string>();

  // The results that the service hasn't taken yet, and who waits for that.
  const untaken = new Map<string, () => void>();

  // Tools whose results the model still has to answer, once it has finished what it says now.
  let owesReply = false;

  // The user speaks, and the service answers them by itself.
  let isUserTurn = false;

  // What to say aloud once nothing else is said.
  const notices: string[] = [];

  // After a turn was given up, the service still sends words of it. Only items that began after count.
  let isClearing = false;
  let hasGivenUp = false;
  let clearLimit: Limit | null = null;
  let settleLimit: Limit | null = null;

  const fresh = new Set<string>();
  const abandoned = new Set<string>();
  const heardItems = new Set<string>();
  const askedCalls = new Set<string>();

  const close = (reason: Error | null): void => {
    if (over.signal.aborted) {
      return;
    }

    if (reply.isPlaying) {
      endSpeech({ isCutShort: true });
    }

    over.abort();
    stream.end(reason);
    ready.reject(reason ?? new Error('the session was closed'));
    socket.close();
  };

  const send = (event: object): void => {
    if (over.signal.aborted) {
      return;
    }

    try {
      socket.send(JSON.stringify(event));
    } catch (error) {
      close(new Error('a message to the service failed', { cause: error }));
    }
  };

  const signalBrowser = (text: string): void => {
    stream.put({ kind: 'signal', text });
  };

  const endSpeech = (how: SpeechEnding): void => {
    const text = reply.transcript === '' && reply.isPlaying ? NO_TRANSCRIPT : reply.transcript;

    if (text !== '') {
      stream.put({ kind: 'spoke', text, isCutShort: how.isCutShort });
    }

    reply.transcript = '';
    reply.isPlaying = false;
    reply.isFinished = false;
  };

  const dropReply = (): void => {
    if (reply.isPlaying) {
      endSpeech({ isCutShort: true });

      for (const itemID of soundItems) {
        send({ type: 'conversation.item.delete', item_id: itemID });
      }
    }

    soundItems.clear();

    reply.requests = [];
  };

  const turns = createTurns(send, () => {
    isUserTurn = true;

    dropReply();
    signalBrowser('heard');

    stream.put({ kind: 'started' });
  });

  // Goes on with what waited for the reply to end. The reply is quiet when nothing did.
  const goOn = (): void => {
    if (isUserTurn || turns.hasReply() || reply.requests.length > 0) {
      return;
    }

    if (owesReply) {
      turns.requestReply(null);

      return;
    }

    if (reply.isPlaying) {
      return;
    }

    const notice = notices.shift();

    if (notice === undefined) {
      stream.put({ kind: 'quiet' });

      return;
    }

    turns.requestReply(`Speak this notice verbatim: ${JSON.stringify(notice)}`);
  };

  // The service didn't settle the interruption, so its sound is dropped and the user says it again.
  const giveUpTurn = (): void => {
    const stage = turns.recover();

    if (stage === null) {
      return;
    }

    settleLimit?.stop();
    fresh.clear();

    reply.id = null;
    reply.requests = [];
    isUserTurn = false;
    isClearing = true;
    hasGivenUp = true;

    clearLimit = startTimer(CLEAR_LIMIT_MS, () => {
      close(new Error('the service did not clear its sound within 5 seconds'));
    });

    signalBrowser(`retry:${stage}`);
  };

  const noteBrowser = (text: string): void => {
    if (text.startsWith('drained:')) {
      // An older reply may drain late.
      if (text === `drained:${String(reply.number)}` && reply.isFinished) {
        turns.signal('drained');

        endSpeech({ isCutShort: false });

        soundItems.clear();

        goOn();
      }
    } else if (text === 'overlap' || text === 'quiet') {
      if (turns.signal(text)) {
        settleLimit?.stop();
        settleLimit = startTimer(SETTLE_LIMIT_MS, giveUpTurn);
      }
    } else {
      close(new Error('the browser sent an unknown signal'));
    }
  };

  const noteItem = (itemID: string | undefined): void => {
    if (itemID !== undefined && turns.acceptsTranscript()) {
      fresh.add(itemID);
    } else if (itemID !== undefined) {
      abandoned.add(itemID);
    }
  };

  const hearWords = (event: ServiceEvent): void => {
    const itemID = event.item_id ?? null;
    const isStale = itemID === null ? hasGivenUp : abandoned.has(itemID);
    const isOld = hasGivenUp && itemID !== null && !fresh.has(itemID);
    const isRepeat = itemID !== null && heardItems.has(itemID);

    if (!turns.acceptsTranscript() || isStale || isOld || isRepeat) {
      return;
    }

    if (itemID !== null) {
      heardItems.add(itemID);
    }

    if (event.transcript !== undefined && event.transcript.trim() !== '') {
      stream.put({ kind: 'heard', text: event.transcript });
    }
  };

  const startReply = (event: ServiceEvent): void => {
    if (event.response === undefined) {
      return;
    }

    // It has every result that the service took before.
    owesReply = false;

    if (!turns.startReply()) {
      // Its end is what an interruption waits for.
      if (turns.isInterrupted()) {
        reply.id = event.response.id;
      }

      return;
    }

    isUserTurn = false;
    reply.id = event.response.id;
    reply.number += 1;
    reply.isFinished = false;
    reply.requests = [];

    signalBrowser(`response:${String(reply.number)}`);
  };

  const playSound = (event: ServiceEvent): void => {
    if (event.delta === undefined || !turns.playAudio()) {
      return;
    }

    if (event.item_id !== undefined) {
      soundItems.add(event.item_id);
    }

    reply.isPlaying = true;

    stream.put({ kind: 'sound', bytes: new Uint8Array(Buffer.from(event.delta, 'base64')) });
  };

  const noteRequest = (event: ServiceEvent): void => {
    const id = event.call_id;
    const name = event.name;

    if (
      !turns.acceptsTools() ||
      id === undefined ||
      name === undefined ||
      event.arguments === undefined ||
      askedCalls.has(id)
    ) {
      return;
    }

    if (!opening.tools.some((tool) => tool.name === name)) {
      close(new Error('the model asked for an unknown tool'));

      return;
    }

    askedCalls.add(id);
    reply.requests.push({ id, name, input: event.arguments });
  };

  const finishReply = (event: ServiceEvent): void => {
    if (event.response === undefined || event.response.id !== reply.id) {
      return;
    }

    const id = event.response.id;

    reply.id = null;

    if (!turns.finishReply()) {
      return;
    }

    const isWhole = event.response.status === 'completed';

    if (!isWhole) {
      reply.requests = [];

      signalBrowser('retry');
    }

    if (reply.isPlaying) {
      reply.isFinished = true;

      signalBrowser(`finished:${String(reply.number)}`);
    }

    if (reply.requests.length > 0) {
      stream.put({ kind: 'asks', id, requests: reply.requests });
    } else {
      goOnWhenQuiet();
    }
  };

  const goOnWhenQuiet = (): void => {
    if (owesReply || !reply.isPlaying) {
      goOn();
    }
  };

  const noteTaken = (event: ServiceEvent): void => {
    const callID = event.item?.call_id;
    const taken = callID === undefined ? undefined : untaken.get(callID);

    if (callID === undefined || taken === undefined) {
      return;
    }

    untaken.delete(callID);

    taken();
  };

  const failOrRecover = (event: ServiceEvent): void => {
    if (event.error?.code === 'response_cancel_not_active') {
      turns.cancelInactive();
    } else if (turns.isInterrupted()) {
      giveUpTurn();
    } else {
      close(new Error(describeServiceError(event.error?.code)));
    }
  };

  const readWhileClearing = (event: ServiceEvent): void => {
    if (event.type === 'input_audio_buffer.cleared') {
      clearLimit?.stop();
      isClearing = false;
    } else if (event.item_id === undefined) {
      noteTaken(event);
    } else {
      abandoned.add(event.item_id);
    }
  };

  const readWhileOpening = (event: ServiceEvent): void => {
    if (event.type === 'error') {
      close(new Error(describeServiceError(event.error?.code)));
    } else if (event.type === 'session.updated') {
      isReady = true;

      signalBrowser('ready');

      ready.resolve(undefined);
    }
  };

  const readWhileOpen = (event: ServiceEvent): void => {
    // Of a reply that was cut short, or that nobody began.
    const isOfOtherReply = event.response_id !== undefined && event.response_id !== reply.id;

    if (isOfOtherReply || (reply.id === null && REPLY_PARTS.has(event.type))) {
      return;
    }

    match(event.type)
      .with('conversation.item.added', 'conversation.item.created', () => {
        noteTaken(event);
      })
      .with('input_audio_buffer.speech_started', () => {
        turns.speechStarted();

        noteItem(event.item_id);
      })
      .with('input_audio_buffer.committed', () => {
        noteItem(event.item_id);

        if (turns.committed()) {
          settleLimit?.stop();
        }
      })
      .with('conversation.item.input_audio_transcription.completed', () => {
        hearWords(event);
      })
      .with('response.created', () => {
        startReply(event);
      })
      .with('response.output_audio.delta', () => {
        playSound(event);
      })
      .with('response.output_audio_transcript.done', () => {
        if (turns.acceptsTools()) {
          reply.transcript += event.transcript ?? '';
        }
      })
      .with('response.function_call_arguments.done', () => {
        noteRequest(event);
      })
      .with('response.done', () => {
        finishReply(event);
      })
      .with('error', () => {
        failOrRecover(event);
      })

      // The service sends more kinds than nixie has a use for.
      .otherwise(() => {});
  };

  const readEvents = async (): Promise<void> => {
    try {
      for await (const message of socket.messages) {
        const event = parseServiceEvent(message);

        if (!isReady) {
          readWhileOpening(event);
        } else if (isClearing) {
          readWhileClearing(event);
        } else {
          readWhileOpen(event);
        }
      }

      close(new Error('the service closed the socket'));
    } catch (error) {
      const reason =
        error instanceof Error ? error : new Error('the socket failed', { cause: error });

      close(reason);
    }
  };

  opening.signal.throwIfAborted();

  opening.signal.addEventListener(
    'abort',
    () => {
      close(new Error('the session was ended', { cause: opening.signal.reason }));
    },
    { once: true },
  );

  send({
    type: 'session.update',
    session: {
      resumption: { enabled: false },
      instructions: opening.instructions,
      voice: opening.voice,
      turn_detection: { type: 'server_vad' },
      audio: { input: { format: SOUND_FORMAT }, output: { format: SOUND_FORMAT } },
      tools: opening.tools.map((tool) => ({
        type: 'function',
        name: tool.name,
        description: tool.description,
        parameters: tool.inputSchema,
      })),
    },
  });

  void readEvents();

  await ready.promise;

  return {
    events: stream.events,
    hear: (sound) => {
      if (sound.length !== FRAME_BYTES) {
        close(new Error('the browser sent a sound frame of the wrong size'));

        return;
      }

      send({
        type: 'input_audio_buffer.append',
        audio: Buffer.from(sound).toString('base64'),
      });
    },
    noteBrowser,
    say: (text, how) => {
      match(how)
        .with('background', () => {
          send({
            type: 'conversation.item.create',
            item: { type: 'message', role: 'user', content: [{ type: 'input_text', text }] },
          });
        })
        .with('aloud', () => {
          notices.push(text);

          if (turns.isIdle()) {
            goOn();
          }
        })
        .exhaustive();
    },
    giveResults: async (_requestID, results) => {
      if (over.signal.aborted) {
        throw new Error('the session ended before it took the results');
      }

      const taken = results.map(
        (result) =>
          new Promise<void>((resolve, reject) => {
            untaken.set(result.id, resolve);

            over.signal.addEventListener(
              'abort',
              () => {
                reject(new Error('the session ended before it took the results'));
              },
              { once: true },
            );
          }),
      );

      for (const result of results) {
        send({
          type: 'conversation.item.create',
          item: { type: 'function_call_output', call_id: result.id, output: result.text },
        });
      }

      await Promise.all(taken);

      owesReply = true;

      reply.requests = reply.requests.filter(
        (request) => !results.some((result) => result.id === request.id),
      );

      goOn();
    },
    [Symbol.asyncDispose]: async () => {
      close(null);

      await socket[Symbol.asyncDispose]();
    },
  };
}

// The reason goes to the log, so it holds the code only when that looks like one.
function describeServiceError(code: string | null | undefined): string {
  return typeof code === 'string' && /^[\w.-]{1,64}$/u.test(code)
    ? `the service sent the error ${code}`
    : 'the service sent an error with no readable code';
}
