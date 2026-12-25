import type {
  Opened,
  Opening,
  SpeechContext,
  SpeechEvent,
  SpeechService,
  ToolText,
} from '../types.ts';

export interface ScriptedSession {
  readonly opening: Opening;

  // What the feature had it say, in order.
  readonly said: { readonly text: string; readonly how: 'aloud' | 'background' }[];
  readonly heard: Uint8Array[];
  readonly browserSignals: string[];
  readonly results: { readonly requestID: string; readonly results: readonly ToolText[] }[];

  // Plays the service's side.
  readonly emit: (event: SpeechEvent) => void;

  // Ends the session as a dropped socket does.
  readonly drop: () => void;
  readonly isClosed: () => boolean;
}

type NextOpening = 'opens' | 'fails' | 'key-refused' | 'takes-no-results';

interface Wake {
  up: () => void;
}

// A speech service that says only what the test has it say. It keeps each session it opened.
export function createScriptedSpeech() {
  const sessions: ScriptedSession[] = [];
  const state: { next: NextOpening } = { next: 'opens' };

  const open = async (opening: Opening, context: SpeechContext): Promise<Opened> => {
    if (state.next === 'key-refused') {
      return { kind: 'key-refused' };
    }

    if (state.next === 'fails') {
      throw new Error('the service did not answer');
    }

    const takesResults = state.next === 'opens';

    // As a real service does, so the network and the key are really used.
    const socket = await context.connect('wss://speech.test/live', {
      secret: context.secret,
      signal: opening.signal,
    });

    const waiting: SpeechEvent[] = [];

    const over = new AbortController();

    const wake: Wake = { up: () => {} };

    const close = (): void => {
      over.abort();
      wake.up();
      socket.close();
    };

    opening.signal.addEventListener('abort', close, { once: true });

    const session: ScriptedSession = {
      opening,
      said: [],
      heard: [],
      browserSignals: [],
      results: [],
      emit: (event) => {
        waiting.push(event);
        wake.up();
      },
      drop: close,
      isClosed: () => over.signal.aborted,
    };

    sessions.push(session);

    return {
      kind: 'opened',
      session: {
        events: readEvents(waiting, wake, over.signal),
        hear: (sound) => {
          session.heard.push(sound);
        },
        noteBrowser: (signal) => {
          session.browserSignals.push(signal);
        },
        say: (text, how) => {
          session.said.push({ text, how });
        },
        giveResults: (requestID, results) => {
          session.results.push({ requestID, results });

          return takesResults ? Promise.resolve() : new Promise(() => {});
        },
        [Symbol.asyncDispose]: () => {
          close();

          return Promise.resolve();
        },
      },
    };
  };

  const service: SpeechService = {
    name: 'Test Speech',
    origin: 'https://speech.test',
    keySites: {
      origins: ['https://speech.test'],
      methods: ['GET'],
      placement: { kind: 'header', header: 'authorization', scheme: 'bearer' },
    },
    defaults: { model: 'speaker-2', dollarsPerMinute: 0.25 },
    voices: ['fern', 'moss'],
    open,
  };

  return {
    service,
    sessions,
    setNext: (next: NextOpening) => {
      state.next = next;
    },
  };
}

async function* readEvents(
  waiting: SpeechEvent[],
  wake: Wake,
  over: AbortSignal,
): AsyncIterable<SpeechEvent> {
  while (!over.aborted) {
    const next = waiting.shift();

    if (next === undefined) {
      await new Promise<void>((resolve) => {
        wake.up = resolve;
      });
    } else {
      yield next;
    }
  }
}
