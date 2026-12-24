import type { TapPurpose } from '@heynixie/devices';
import type { TestAuthenticator } from '@heynixie/devices/test-utils';
import invariant from 'tiny-invariant';
import type { StoryNixie } from './types.ts';

// What the passkey answers to a tap that nixie asked for.
export async function answerStoryTap(
  nixie: StoryNixie,
  sessionID: string,
  passkey: TestAuthenticator,
  purpose: TapPurpose,
) {
  const asked = await nixie.signedIn().taps.ask({ sessionID, purpose });

  invariant(asked.kind === 'asked', () => `no tap was asked for: ${asked.kind}`);

  return passkey.assert(asked.options);
}
