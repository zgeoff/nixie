import type { Resolution } from '@heynixie/models';
import { createRecordings } from '@heynixie/recordings';
import type { Listening } from '@heynixie/recordings';
import type { PaidPort } from '@heynixie/spending';
import type { MediaProviders } from './build-media-providers.ts';
import type { buildNixieModels } from './build-nixie-models.ts';

export function buildNixieRecordings(
  media: MediaProviders,
  models: ReturnType<typeof buildNixieModels>,
  paid: PaidPort,
) {
  const accounts = models.forPurpose('recordings');
  const [first] = media.listeners;

  const bind = (read: Resolution): Listening | null => {
    if (read.kind !== 'ready') {
      return null;
    }

    const adapter = media.listeners.find((candidate) => candidate.id === read.provider);
    const sealRemoval = read.sealRemoval;

    if (adapter === undefined || sealRemoval === undefined) {
      return null;
    }

    return {
      ...read.route,
      revision: read.revision,
      provider: read.provider,
      origin: read.origin,
      label: read.label,
      uses: read.uses,
      ask: (asked, context) => adapter.ask(asked, { ...context, secret: read.secret, sealRemoval }),
    };
  };

  return createRecordings({
    listener: {
      name: first.name,
      origin: first.origin,
      defaults: first.defaults,
      quote: models.quoteListening,
      resolve: async (wired, values) => {
        if (values.connectionID === null) {
          return null;
        }

        const read = await accounts.resolve(wired, {
          connectionID: values.connectionID,
          model: values.model,
        });

        return bind(read);
      },
      resolveQueued: async (wired, grantID, model) => {
        const read = await accounts.resolveQueued(wired, grantID, model);

        return bind(read);
      },
    },
    paid,
  });
}
