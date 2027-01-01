import { startStandInGrok } from '@heynixie/speech-xai/test-utils';
import type { StandInGrok } from '@heynixie/speech-xai/test-utils';

// The only key that the stand-in takes. A check types it on the Call settings page.
const STAND_IN_KEY = 'a-stand-in-speech-key';

// The stand-in for the service that speaks on a call.
export function startSpeechAPI(): StandInGrok {
  return startStandInGrok({ key: STAND_IN_KEY });
}
