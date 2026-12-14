import type { SpeechLayer, VoiceConfig } from '@heynixie/calls';
import type { Clock } from '@heynixie/clock';
import type { CredentialAccess } from '@heynixie/credentials';
import { MissingCredentialError } from '@heynixie/credentials';
import type { Logger } from '@heynixie/logger';
import { buildGrokSpeech } from '@heynixie/speech-xai';

export interface ServerSpeechOptions {
  readonly voice: VoiceConfig;
  readonly credentials: CredentialAccess;
  readonly clock: Clock;
  readonly logEvent: Logger;
}

export function buildServerSpeech(options: ServerSpeechOptions): SpeechLayer | null {
  const reference = findCredential(options, options.voice);

  if (reference === null) {
    return null;
  }

  const origins = ['https://api.x.ai'];

  const key = options.credentials.store.register(reference, {
    kind: 'static',
    label: 'Grok Voice',
    origins,
  });

  const fetcher = options.credentials.store.fetcher(key, origins);

  return buildGrokSpeech({ openSocket: (url) => fetcher.openSocket(url) });
}

function findCredential(options: ServerSpeechOptions, voice: VoiceConfig) {
  try {
    return options.credentials.resolveCredential({
      class: 'connector',
      reference: voice.credential,
      configKey: 'voice.credential',
    });
  } catch (error) {
    if (error instanceof MissingCredentialError) {
      options.logEvent('calls.speech_credential_missing', { reason: error.message }, 'warn');

      return null;
    }

    throw error;
  }
}
