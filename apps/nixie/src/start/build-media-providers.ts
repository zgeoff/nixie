import { createOpenAIImages } from '@heynixie/image-openai';
import { createVeniceImages } from '@heynixie/image-venice';
import { imageModel } from '@heynixie/images';
import { createGeminiImages, createGeminiListener } from '@heynixie/inference-gemini';
import type { Clock } from '@heynixie/kernel';
import type { Product, Purpose } from '@heynixie/models';
import { createGrokVoice } from '@heynixie/speech-xai';

export type MediaProviders = ReturnType<typeof buildMediaProviders>;

export function buildMediaProviders(clock: Clock, stop: NonNullable<Purpose['stop']>) {
  const drawings = [
    { ...createOpenAIImages(), id: 'openai-key' },
    createGeminiImages(),
    createVeniceImages(),
  ];

  const listeners = [{ id: 'gemini', ...createGeminiListener({ clock }) }] as const;
  const speakers = [{ id: 'xai', ...createGrokVoice({ clock }) }] as const;

  const products: Product[] = [
    ...drawings.map((adapter) =>
      buildProduct(adapter.id, adapter.name, {
        id: 'pictures',
        requires: 'images',
        origin: `https://${adapter.host}`,
        sites: adapter.keySites,
        models: adapter.models.map((model) => model.model),
        catalogue: {
          list: adapter.listModels,
          validate: (rows) => {
            const result = imageModel.array().min(1).max(500).safeParse(rows);

            return result.success ? JSON.stringify(result.data) : null;
          },
        },
        disclosure:
          'Send prompts, source pictures and references to draw or edit pictures. Check available models daily.',
      }),
    ),
    ...listeners.map((adapter) =>
      buildProduct(adapter.id, adapter.name, {
        id: 'recordings',
        requires: 'recordings',
        temporaryUploads: true,
        origin: adapter.origin,
        sites: adapter.keySites,
        models: [adapter.defaults.model],
        disclosure:
          'Send the entire audio file and question, including when asking about part of it. Upload large recordings temporarily and delete them afterwards.',
      }),
    ),
    ...speakers.map((adapter) =>
      buildProduct(adapter.id, adapter.company, {
        id: 'live-speech',
        requires: 'calls',
        origin: adapter.origin,
        sites: adapter.keySites,
        models: [adapter.defaults.model],
        allowOperation: 'calls.allow',
        stop,
        disclosure:
          'Send microphone audio, recent chat, the agent’s persona and instructions, its memory index and tool results, including memories it looks up. Short memories can go in full.',
      }),
    ),
  ];

  return { drawings, listeners, speakers, products };
}

function buildProduct(id: string, name: string, purpose: Purpose): Product {
  return {
    id,
    name,
    connect: { kind: 'paste', sites: purpose.sites, asks: `Paste an API key from ${name}.` },
    purposes: [purpose],
  };
}
