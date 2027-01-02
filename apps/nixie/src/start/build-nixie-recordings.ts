import type { Resolution } from '@heynixie/models';
import { createRecordings } from '@heynixie/recordings';
import type { Listening } from '@heynixie/recordings';
import type { PaidPort } from '@heynixie/spending';
import invariant from 'tiny-invariant';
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

    if (adapter === undefined || (adapter.temporaryUploads === true && sealRemoval === undefined)) {
      return null;
    }

    return {
      ...read.route,
      revision: read.revision,
      provider: read.provider,
      origin: read.origin,
      label: read.label,
      uses: read.uses,
      ask: async (asked, context) => {
        const line = {
          signal: context.signal,
          fetch: context.fetch,
          noteRemovalFailed: context.noteRemovalFailed,
          secret: read.secret,
          noteKeyRefused: () =>
            context.record((wired) => models.noteCredentialResult(wired, read, 'refused')),
        };

        const ask = () => {
          if (adapter.temporaryUploads !== true) {
            return adapter.ask(asked, line);
          }

          invariant(sealRemoval !== undefined, 'an upload needs a removal receipt');

          return adapter.ask(asked, { ...line, sealRemoval });
        };

        const answer = await ask();

        if (read.wasRefused) {
          await context.record((wired) => models.noteCredentialResult(wired, read, 'accepted'));
        }

        return answer;
      },
    };
  };

  return createRecordings({
    listener: {
      providerID: first.id,
      name: first.name,
      origin: first.origin,
      defaults: first.defaults,
      quote: models.quoteListening,
      describe: async (wired, connectionID) => {
        const account = await accounts.describe(wired, connectionID);

        const service = media.listeners.find((item) => item.id === account.recordedProvider);

        return {
          ...account,
          providerID: account.recordedProvider,
          defaults: service?.defaults ?? first.defaults,
        };
      },
      resolve: async (wired, values) => {
        if (values.connectionID === null) {
          return null;
        }

        const read = await accounts.resolve(wired, {
          connectionID: values.connectionID,
          model: values.model,
        });

        return read.kind === 'ready' ? bind(read) : read;
      },
      resolveQueued: async (wired, grantID, model) => {
        const read = await accounts.resolveQueued(wired, grantID, model);

        return bind(read);
      },
    },
    paid,
  });
}
