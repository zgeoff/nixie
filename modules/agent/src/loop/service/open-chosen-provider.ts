import { SendRefusedError } from '@heynixie/kernel';
import type { ActionOrigin, Effect, ServiceContext } from '@heynixie/kernel';
import { pick } from '@zgeoff/std';
import type { Harness, ModelEvent, OpenGuest, SendOut } from '../../types.ts';
import { NO_MODEL_WAIT } from '../constants.ts';
import type { LoopModel } from '../types.ts';
import type { ChosenModel } from './types.ts';

interface ProviderParts<Profile> {
  readonly harness: Harness<Profile>;
  readonly openGuest: OpenGuest;
  readonly openNetwork: ServiceContext['openNetwork'];
  readonly feature: string;
  readonly work: Effect;
  readonly origin: ActionOrigin | undefined;
  readonly signal: AbortSignal;

  // Hears each request before it leaves, and returns what to send in its place. null when nobody does.
  readonly tellSent: ((url: string, init: RequestInit) => Promise<RequestInit>) | null;
}

// Opens a network for one request and builds the provider that sends on it. A network that lacks any
// place the model needs is closed again, so nothing goes out.
export async function openChosenProvider<Profile>(
  chosen: Pick<ChosenModel<Profile>, 'profile' | 'send' | 'owner' | 'reaches'>,
  parts: ProviderParts<Profile>,
): ReturnType<LoopModel['openProvider']> {
  const scoped = chosen.reaches.some((reach) => reach.scope !== undefined);

  if (scoped && parts.origin === undefined) {
    return { kind: 'refused', wait: NO_MODEL_WAIT };
  }

  // A delegated request still runs as the worker. Check both parties even
  // when the model names no account for the caller to use.
  const origin = scoped || parts.origin?.work !== undefined ? parts.origin : undefined;

  const reaches =
    origin === undefined
      ? chosen.reaches
      : chosen.reaches.map((reach) => ({
          ...reach,
          scope: reach.scope ?? { uses: [], input: {} },
        }));

  const opened = await parts.openNetwork({
    feature: chosen.owner ?? parts.feature,
    work: parts.work,
    reaches,
    ...(origin === undefined ? {} : { origin }),
    signal: parts.signal,
  });

  const [refused] = opened.refused;

  if (refused !== undefined) {
    opened.close();

    return {
      kind: 'refused',
      wait: {
        kind: 'place',
        origin: refused.origin,
        text: `nixie may not send to ${refused.origin}: ${refused.reason.replace(/\.$/u, '')}.`,
      },
    };
  }

  const held: { refusal: SendRefusedError | null } = { refusal: null };

  const send: SendOut = async (url, init) => {
    const leaving = parts.tellSent === null ? init : await parts.tellSent(url, init);

    try {
      return await chosen.send(opened.network, url, leaving);
    } catch (error) {
      held.refusal = error instanceof SendRefusedError ? error : held.refusal;
      throw error;
    }
  };

  try {
    const provider = parts.harness(chosen.profile, send, parts.openGuest);

    return {
      kind: 'open',
      provider: {
        ...pick(provider, ['maxRequestBytes']),
        stream: (request, signal) =>
          nameRefusal(provider.stream(request, signal), () => held.refusal),
      },
      close: opened.close,
    };
  } catch (error) {
    opened.close();
    throw error;
  }
}

// A harness sees a refused send as an error of the provider, which never heard of it. The request
// ends with the reason nixie gave instead.
async function* nameRefusal(
  events: AsyncIterable<ModelEvent>,
  readRefusal: () => SendRefusedError | null,
): AsyncGenerator<ModelEvent> {
  for await (const event of events) {
    const refusal = readRefusal();

    yield event.kind === 'failed' && refusal !== null
      ? { ...event, error: refusal.canClear ? 'unknown' : 'not_allowed', detail: refusal.message }
      : event;
  }
}
