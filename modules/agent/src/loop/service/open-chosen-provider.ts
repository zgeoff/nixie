import type { ServiceContext } from '@heynixie/kernel';
import type { Harness, OpenGuest } from '../../types.ts';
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

  try {
    const provider = parts.harness(
      chosen.profile,
      (url, init) => chosen.send(opened.network, url, init),
      parts.openGuest,
    );

    return { kind: 'open', provider, close: opened.close };
  } catch (error) {
    opened.close();
    throw error;
  }
}
