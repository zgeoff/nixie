import { createGeminiImages } from '@heynixie/image-gemini';
import { createOpenAIImages } from '@heynixie/image-openai';
import { createVeniceImages } from '@heynixie/image-venice';
import { createImages } from '@heynixie/images';
import type { ImagesOptions } from '@heynixie/images';

// The pictures, with the providers and the profiles that hold until the user changes them.
export function buildNixieImages(options: Omit<ImagesOptions, 'defaults' | 'providers'>) {
  return createImages({
    ...options,
    providers: [createOpenAIImages(), createGeminiImages(), createVeniceImages()],
    defaults: {
      defaultProfile: 'openai',
      profiles: {
        openai: { provider: 'openai', model: 'gpt-image-2.6-flare' },
        google: { provider: 'gemini', model: 'gemini-nano-banana-3' },
      },
    },
  });
}
