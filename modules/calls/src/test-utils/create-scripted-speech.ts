import type { ActionID, SealedSecret } from '@heynixie/kernel';
import { createTestAccounts } from '@heynixie/secrets/test-utils';
import type {
  Opened,
  Opening,
  Speaker,
  SpeechContext,
  SpeechEvent,
  SpeechService,
  ToolText,
} from '../types.ts';

interface AdapterContext extends SpeechContext {
  readonly secret: SealedSecret;
}

interface ScriptedSession {
  readonly opening: Opening;

  // What the feature had it say, in order.
  readonly said: { readonly text: string; readonly how: 'aloud' | 'background' }[];
  readonly heard: Uint8Array[];
  readonly browserSignals: string[];
  readonly results: { readonly requestID: string; readonly results: readonly ToolText[] }[];

  // Plays the service's side.
  readonly emit: (event: SpeechEvent) => void;

  // Takes the results that wait, in a session that opened as takes-no-results.
  readonly takeResults: () => void;

  // Ends the session as a dropped socket does, so its events end with an error.
  readonly drop: () => void;
  readonly isClosed: () => boolean;
}

type NextOpening = 'opens' | 'fails' | 'key-refused' | 'takes-no-results';

interface Wake {
  up: () => void;
}

// Why the session ended, or null for an end that nixie asked for.
interface Ending {
  error: Error | null;
}

// A speech service that says only what the test has it say. It keeps each session it opened.
export function createScriptedSpeech() {
  const sessions: ScriptedSession[] = [];
  const state: { next: NextOpening } = { next: 'opens' };

  const open = async (opening: Opening, context: AdapterContext): Promise<Opened> => {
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

    const ending: Ending = { error: null };
    const taken = Promise.withResolvers<void>();
    const wake: Wake = { up: () => {} };

    const close = (error: Error | null): void => {
      ending.error ??= over.signal.aborted ? null : error;

      over.abort();
      wake.up();
      socket.close();
    };

    // The network can cut the socket off, such as for a rule.
    const watchSocket = async (): Promise<void> => {
      try {
        await Array.fromAsync(socket.messages);
      } catch (error) {
        close(new Error('the socket failed', { cause: error }));
      }
    };

    void watchSocket();

    opening.signal.addEventListener(
      'abort',
      () => {
        close(new Error('the session was ended'));
      },
      { once: true },
    );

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
      takeResults: taken.resolve,
      drop: () => {
        close(new Error('the service closed the socket'));
      },
      isClosed: () => over.signal.aborted,
    };

    sessions.push(session);

    return {
      kind: 'opened',
      session: {
        events: readEvents(waiting, wake, { signal: over.signal, ending }),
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

          return takesResults ? Promise.resolve() : taken.promise;
        },
        [Symbol.asyncDispose]: () => {
          close(null);

          return Promise.resolve();
        },
      },
    };
  };

  const speaker: Speaker = {
    name: 'Test Speech',
    company: 'Test Speech Company',
    origin: 'https://speech.test',
    defaults: { model: 'speaker-2' },
    voices: ['fern', 'moss'],
  };

  const sites = {
    origins: [speaker.origin],
    methods: ['GET'],
    placement: { kind: 'header', header: 'authorization', scheme: 'bearer' },
  } as const;

  const approved = new Map<string, ActionID>();

  const buildService = () => {
    const accounts = createTestAccounts([sites]);

    const service: SpeechService = {
      suggestion: speaker,
      quote: (dollars) => dollars,
      describe: (_wired, connectionID) =>
        Promise.resolve({
          label: connectionID,
          provider: speaker.company,
          origin: speaker.origin,
          uses: [],
          disclosure: 'Test calls.',
          basis: connectionID,
          speaker,
        }),
      allow: async (wired, connectionID, actionID) => {
        await accounts.connect(wired, { connectionID, sites, value: 'thistle-key-77' });

        approved.set(connectionID, actionID);

        return null;
      },
      resolve: async (wired, selection) => {
        const connectionID = selection.connectionID;

        if (connectionID === undefined) {
          return null;
        }

        const account = await accounts.resolve(wired, connectionID, selection.grantID);

        const actionID = approved.get(connectionID);

        if (account === null || actionID === undefined) {
          return null;
        }

        return {
          ...account,
          connectionID,
          provider: 'speech',
          actionID,
          origin: speaker.origin,
          refused: () => Promise.resolve(),
          open: (opening, context) => open(opening, { ...context, secret: account.secret }),
        };
      },
    };

    return { accounts, service };
  };

  return {
    buildService,
    sessions,
    setNext: (next: NextOpening) => {
      state.next = next;
    },
  };
}

interface Over {
  readonly signal: AbortSignal;
  readonly ending: Ending;
}

async function* readEvents(
  waiting: SpeechEvent[],
  wake: Wake,
  over: Over,
): AsyncIterable<SpeechEvent> {
  while (!over.signal.aborted) {
    const next = waiting.shift();

    if (next === undefined) {
      await new Promise<void>((resolve) => {
        wake.up = resolve;
      });
    } else {
      yield next;
    }
  }

  if (over.ending.error !== null) {
    throw over.ending.error;
  }
}
