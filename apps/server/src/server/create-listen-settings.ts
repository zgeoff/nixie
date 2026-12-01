import { geminiAudioAPI } from '@heynixie/audio-gemini';
import type { ProviderFetch } from '@heynixie/connectors/connector';
import type { ListenConfig } from '@heynixie/connectors/listen';
import type { CredentialAccess } from '@heynixie/credentials';
import invariant from 'tiny-invariant';

export interface ListenSettings {
  // adds the API key on the host, so the key never reaches the tool, a sandbox or a record
  readonly fetch: ProviderFetch;
  readonly apiURL: string;
  readonly model: string;
  readonly priceMicrosPerSecond: number;
  readonly priceMicrosPerCall: number;
}

// The listen settings, or null when the config has no listen section, which turns the tool off.
export function createListenSettings(
  config: ListenConfig | undefined,
  credentials: CredentialAccess,
): ListenSettings | null {
  if (config === undefined) {
    return null;
  }

  const ref = credentials.resolveCredential({
    class: 'connector',
    reference: config.credential,
    configKey: 'listen.credential',
  });

  invariant(ref !== null, 'the resolver stops at a missing connector entry');

  const apiURL = config.api_url ?? geminiAudioAPI.url;

  const origin = new URL(apiURL).origin;

  const binding = credentials.store.register(ref, {
    kind: 'static',
    label: geminiAudioAPI.label,
    origins: [origin],
    placement: geminiAudioAPI.placement,
  });

  return {
    fetch: credentials.store.fetcher(binding, [origin]),
    apiURL,
    model: config.model ?? geminiAudioAPI.model,
    priceMicrosPerSecond: config.price_micros_per_second ?? geminiAudioAPI.secondMicros,
    priceMicrosPerCall: config.price_micros_per_call ?? geminiAudioAPI.callMicros,
  };
}
