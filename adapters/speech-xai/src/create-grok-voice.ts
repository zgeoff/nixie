import type { Clock } from '@heynixie/kernel';
import { KEY_URL, OPEN_LIMIT_MS, ORIGIN, SOCKET_URL } from './constants.ts';
import { openGrokSession } from './open-grok-session.ts';
import type { GrokContext, GrokOpened, GrokOpening } from './types.ts';

export interface GrokVoiceOptions {
  readonly clock: Pick<Clock, 'sleep'>;
}

// xAI's voice model, which hears the user and answers in its own voice.
export function createGrokVoice(options: GrokVoiceOptions) {
  return {
    name: 'Grok Voice',
    origin: ORIGIN,
    keySites: {
      origins: [ORIGIN],
      paths: ['/v1/'],
      methods: ['GET' as const],
      placement: {
        kind: 'header' as const,
        header: 'authorization',
        scheme: 'bearer' as const,
      },
    },

    // The price of a minute, as the service's own list gives it.
    defaults: { model: 'grok-voice-3.0', dollarsPerMinute: 0.08 },
    voices: [
      'eve',
      'altair',
      'ara',
      'atlas',
      'carina',
      'castor',
      'celeste',
      'cosmo',
      'helios',
      'helix',
      'iris',
      'kepler',
      'leo',
      'lumen',
      'luna',
      'lux',
      'naksh',
      'orion',
      'perseus',
      'rex',
      'rigel',
      'sal',
      'sirius',
      'ursa',
      'zagan',
      'zenith',
    ],
    open: async <Secret>(
      opening: GrokOpening,
      context: GrokContext<Secret>,
    ): Promise<GrokOpened> => {
      const late = new AbortController();

      const signal = AbortSignal.any([opening.signal, late.signal]);

      const opened = new AbortController();

      const giveUp = async (): Promise<void> => {
        await options.clock.sleep(OPEN_LIMIT_MS, AbortSignal.any([opened.signal, opening.signal]));

        if (!opened.signal.aborted) {
          late.abort(new Error('the service was not ready within 12 seconds'));
        }
      };

      void giveUp();

      try {
        const url = new URL(SOCKET_URL);

        url.searchParams.set('model', opening.model);

        const socket = await context.connect(url.href, { secret: context.secret, signal });

        const session = await openGrokSession({
          socket,
          opening: { ...opening, signal },
          clock: options.clock,
        });

        return { kind: 'opened', session };
      } catch (error) {
        signal.throwIfAborted();

        const isRefused = await readIsKeyRefused(context, signal);

        if (isRefused) {
          return { kind: 'key-refused' };
        }

        throw error;
      } finally {
        opened.abort();
      }
    },
  };
}

// A socket that fails to open doesn't say why in a form to rely on, so this asks about the key alone.
// The service answers 400 to a key it doesn't know.
async function readIsKeyRefused<Secret>(
  context: GrokContext<Secret>,
  signal: AbortSignal,
): Promise<boolean> {
  try {
    const reply = await context.fetch(KEY_URL, { secret: context.secret, signal });

    await reply.body?.cancel();

    return [400, 401, 403].includes(reply.status);
  } catch {
    return false;
  }
}
