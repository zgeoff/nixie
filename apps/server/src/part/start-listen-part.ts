import { buildGeminiAudio } from '@heynixie/audio-gemini';
import invariant from 'tiny-invariant';
import type { ConversationListen } from '../conversation/types';
import type { ListenSettings } from '../server/create-listen-settings';
import { buildStubAudioListener } from '../test-utils/build-stub-audio-listener';

interface ListenPartOptions {
  readonly listenSettings: ListenSettings | null;
  readonly isHarnessed: boolean;
}

// The listen tool's listener and its prices. The part is planned only when the config has a listen
// section, which is when the settings exist. The test build answers each call with a stub under a
// harness.
export function startListenPart(options: ListenPartOptions): Promise<ConversationListen> {
  const settings = options.listenSettings;

  invariant(settings !== null, 'the listen part starts only with a listen section');

  return Promise.resolve({
    listener:
      NIXIE_TEST_BUILD && options.isHarnessed
        ? buildStubAudioListener()
        : buildGeminiAudio({
            fetch: settings.fetch,
            apiURL: settings.apiURL,
            model: settings.model,
          }),
    priceMicrosPerSecond: settings.priceMicrosPerSecond,
    priceMicrosPerCall: settings.priceMicrosPerCall,
  });
}
