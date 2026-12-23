import { PlaceRefusedError } from '@heynixie/kernel';
import type { ServiceContext } from '@heynixie/kernel';
import type { Harness, ModelEvent, OpenGuest, SendOut } from '../../types.ts';
import type { LoopModel } from '../types.ts';
import type { ChosenModel } from './types.ts';

interface ProviderParts<Profile> {
  readonly harness: Harness<Profile>;
  readonly openGuest: OpenGuest;
  readonly openNetwork: () => ReturnType<ServiceContext['openNetwork']>;
}

// Opens a network for one request and builds the provider that sends on it. A network that lacks any
// place the model needs is closed again, so nothing goes out.
export async function openChosenProvider<Profile>(
  chosen: Pick<ChosenModel<Profile>, 'profile' | 'send'>,
  parts: ProviderParts<Profile>,
): ReturnType<LoopModel['openProvider']> {
  const opened = await parts.openNetwork();

  if (opened.refused.length > 0) {
    opened.close();

    return { kind: 'refused' };
  }

  const held: { refusal: PlaceRefusedError | null } = { refusal: null };

  const send: SendOut = async (url, init) => {
    try {
      return await chosen.send(opened.network, url, init);
    } catch (error) {
      held.refusal = error instanceof PlaceRefusedError ? error : held.refusal;
      throw error;
    }
  };

  try {
    const provider = parts.harness(chosen.profile, send, parts.openGuest);

    return {
      kind: 'open',
      provider: {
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
// ends with the network's own reason in its place.
async function* nameRefusal(
  events: AsyncIterable<ModelEvent>,
  readRefusal: () => PlaceRefusedError | null,
): AsyncGenerator<ModelEvent> {
  for await (const event of events) {
    const refusal = readRefusal();

    yield event.kind === 'failed' && refusal !== null
      ? { ...event, error: 'unknown', detail: refusal.message }
      : event;
  }
}
