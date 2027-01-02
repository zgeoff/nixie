import { createImages } from '@heynixie/images';
import type { Drawing, ImagesOptions } from '@heynixie/images';
import type { Resolution } from '@heynixie/models';
import type { MediaProviders } from './build-media-providers.ts';
import type { buildNixieModels } from './build-nixie-models.ts';

export function buildNixieImages(
  media: MediaProviders,
  models: ReturnType<typeof buildNixieModels>,
  options: Omit<ImagesOptions, 'defaults' | 'drawing'>,
) {
  const accounts = models.forPurpose('pictures');

  const bind = (read: Resolution): Drawing | null => {
    if (read.kind !== 'ready') {
      return null;
    }

    const adapter = media.drawings.find((candidate) => candidate.id === read.provider);

    if (adapter === undefined) {
      return null;
    }

    return {
      ...read.route,
      provider: read.provider,
      revision: read.revision,
      uses: read.uses,
      label: read.label,
      draw: async (request, context) => {
        const answer = await adapter.draw(request, {
          network: context.network,
          signal: context.signal,
          secret: read.secret,
          noteKeyRefused: () =>
            context.record((wired) => models.noteCredentialResult(wired, read, 'refused')),
        });

        if (answer.kind === 'image' && read.wasRefused) {
          await context.record((wired) => models.noteCredentialResult(wired, read, 'accepted'));
        }

        return answer;
      },
    };
  };

  return createImages({
    ...options,
    drawing: {
      providers: media.drawings.map((adapter) => ({
        id: adapter.id,
        name: adapter.name,
        host: adapter.host,
        models: adapter.models,
        takes: adapter.takes,
      })),
      describe: accounts.describe,
      list: accounts.list,
      quote: models.quoteDrawing,
      resolve: async (wired, profile) => {
        if (profile.connectionID === undefined) {
          return null;
        }

        const read = await accounts.resolve(wired, {
          connectionID: profile.connectionID,
          model: profile.model,
        });

        return read.kind === 'ready' ? bind(read) : read;
      },
      resolveQueued: async (wired, provider, grantID, model) => {
        const read = await accounts.resolveQueued(wired, grantID, model);

        const current = bind(read);

        return current?.provider === (provider === 'openai' ? 'openai-key' : provider)
          ? current
          : null;
      },
    },
    defaults: {
      defaultProfile: 'openai',
      profiles: {
        openai: { provider: 'openai-key', model: 'gpt-image-2.6-flare' },
        google: { provider: 'gemini', model: 'gemini-nano-banana-3' },
      },
    },
  });
}
