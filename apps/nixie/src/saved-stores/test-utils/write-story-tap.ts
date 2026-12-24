import type { TapPurpose } from '@heynixie/devices';
import type { TestAuthenticator } from '@heynixie/devices/test-utils';
import type { Presence } from '@heynixie/kernel';
import invariant from 'tiny-invariant';
import { answerStoryTap } from './answer-story-tap.ts';
import type { StoryNixie } from './types.ts';

// Taps the passkey for one act, and returns the presence that the act brings.
export async function writeStoryTap(
  nixie: StoryNixie,
  sessionID: string,
  passkey: TestAuthenticator,
  purpose: TapPurpose,
): Promise<Presence> {
  const evidence = await answerStoryTap(nixie, sessionID, passkey, purpose);
  const tapped = await nixie.signedIn().taps.verify({ sessionID, purpose, evidence });

  invariant(tapped.kind === 'tapped', () => `the tap was refused: ${JSON.stringify(tapped)}`);

  return tapped.presence;
}
