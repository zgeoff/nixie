import type { PolicyInput, Ruling, WiredRead } from '@heynixie/kernel';

// Asks before a photo of the user's goes out, and allows the rest, as the starter rules do.
export function rulePhotosAsk(_wired: WiredRead, input: PolicyInput): Promise<Ruling> {
  const isPhotoSent = input.impact.effects?.includes('images.send-photo') === true;

  return Promise.resolve({
    kind: isPhotoSent ? 'ask' : 'allow',
    reason: { text: 'as set', credits: [] },
  });
}
