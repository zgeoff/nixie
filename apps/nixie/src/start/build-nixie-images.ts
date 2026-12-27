import { createGeminiImages } from '@heynixie/image-gemini';
import { createOpenAIImages } from '@heynixie/image-openai';
import { createVeniceImages } from '@heynixie/image-venice';
import { createImages } from '@heynixie/images';
import type { ImagesOptions } from '@heynixie/images';

// Rounded up from 25 December 2026, because a prompt and a picture that goes with it cost a little too:
// https://developers.openai.com/api/docs/guides/image-generation#calculating-costs
const OPENAI_PRICES = { '1024x1024': 0.06, '1536x1024': 0.05, '1024x1536': 0.05 };

// Rounded up from https://ai.google.dev/gemini-api/docs/pricing on the same day.
const GEMINI_PRICES = { '1024x1024': 0.04, '1536x1024': 0.04, '1024x1536': 0.04 };

// The pictures, with the providers and the profiles that hold until the user changes them.
export function buildNixieImages(options: Omit<ImagesOptions, 'defaults' | 'providers'>) {
  return createImages({
    ...options,
    providers: [createOpenAIImages(), createGeminiImages(), createVeniceImages()],
    defaults: {
      defaultProfile: 'openai',
      profiles: {
        openai: { provider: 'openai', model: 'gpt-image-2.6-flare', dollars: OPENAI_PRICES },
        google: { provider: 'gemini', model: 'gemini-nano-banana-3', dollars: GEMINI_PRICES },
      },
    },
  });
}
