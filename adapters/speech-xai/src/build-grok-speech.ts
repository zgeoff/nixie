import type { SpeechLayer } from '@heynixie/calls';
import { openGrokSession } from './open-grok-session';
import type { GrokSession, SpeechSocket } from './types';

const voices = new Set([
  'carina',
  'zagan',
  'helix',
  'orion',
  'luna',
  'iris',
  'altair',
  'zenith',
  'perseus',
  'helios',
  'lux',
  'kepler',
  'rigel',
  'cosmo',
  'celeste',
  'ursa',
  'sirius',
  'lumen',
  'castor',
  'naksh',
  'atlas',
  'aurora',
  'liora',
  'ara',
  'eve',
  'leo',
  'rex',
  'sal',
]);

const model = 'grok-voice-3.0';

interface GrokOptions {
  readonly openSocket: (url: string) => Promise<SpeechSocket>;
}

export function buildGrokSpeech(options: GrokOptions): SpeechLayer {
  const sessions = new Map<string, GrokSession>();

  // a session can drop before the call reads its events, and the stream then still holds the reason
  const unread = new Map<string, GrokSession['events']>();

  return {
    model,
    supportsVoice: (voice) => voices.has(voice),
    open: async (input) => {
      if (!voices.has(input.voice)) {
        return { error: 'SPEECH_UNAVAILABLE' };
      }

      const sessionID = crypto.randomUUID();

      try {
        const socket = await options.openSocket(`wss://api.x.ai/v1/realtime?model=${model}`);

        const session = openGrokSession(socket, input, () => {
          sessions.delete(sessionID);
        });

        sessions.set(sessionID, session);

        if (!(await session.ready) || !sessions.has(sessionID)) {
          return { error: 'SPEECH_UNAVAILABLE' };
        }

        unread.set(sessionID, session.events);

        return { sessionID };
      } catch {
        sessions.get(sessionID)?.close();

        return { error: 'SPEECH_UNAVAILABLE' };
      }
    },
    attach: (id, device) => sessions.get(id)?.attach(device) ?? null,
    say: (id, text) => {
      sessions.get(id)?.say(text);

      return Promise.resolve();
    },
    inform: (id, text) => sessions.get(id)?.inform(text),
    results: (id, responseID, results) =>
      sessions.get(id)?.results(responseID, results) ?? Promise.resolve(false),
    events: async function* events(id) {
      const stream = unread.get(id);

      unread.delete(id);

      if (stream === undefined) {
        yield { kind: 'dropped', reason: 'the session had already ended' };

        return;
      }

      yield* stream;
    },
    close: (id) => {
      sessions.get(id)?.close();
      unread.delete(id);

      return Promise.resolve();
    },
  };
}
