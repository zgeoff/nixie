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

  return {
    model,
    supportsVoice: (voice) => voices.has(voice),
    open: async (input) => {
      if (input.sdpOffer !== 'relay' || !voices.has(input.voice)) {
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

        return { sessionID, sdpAnswer: 'relay' };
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
    answer: () => Promise.reject(new Error('Native calls do not accept hand-offs')),
    events: async function* events(id) {
      const session = sessions.get(id);

      if (session === undefined) {
        yield { kind: 'dropped' };

        return;
      }

      yield* session.events;
    },
    close: (id) => {
      sessions.get(id)?.close();

      return Promise.resolve();
    },
  };
}
