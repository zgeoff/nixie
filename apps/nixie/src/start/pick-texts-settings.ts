import type { NixieEnvSettings } from '../types.ts';

export interface TextsSettings {
  // How often nixie asks the phone provider for new texts.
  readonly pollIntervalMs: number;

  // The address of the provider's API, such as https://api.twilio.com.
  readonly providerURL: string;
}

const DEFAULT_POLL_INTERVAL_MS = 20_000;
const DEFAULT_PROVIDER_URL = 'https://api.twilio.com';

export function pickTextsSettings(
  settings: Partial<
    Pick<NixieEnvSettings, 'NIXIE_TEXTS_POLL_INTERVAL' | 'NIXIE_TEXTS_PROVIDER_URL'>
  >,
): TextsSettings {
  return {
    pollIntervalMs: settings.NIXIE_TEXTS_POLL_INTERVAL ?? DEFAULT_POLL_INTERVAL_MS,
    providerURL: settings.NIXIE_TEXTS_PROVIDER_URL ?? DEFAULT_PROVIDER_URL,
  };
}
