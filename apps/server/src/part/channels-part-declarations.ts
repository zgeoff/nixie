import { sessionHooks } from '@heynixie/api';
import { buildPushSessionHook } from '@heynixie/channels';
import { checkPromptProposal } from '@heynixie/definitions';
import { vapidPrivateKeySchema } from '../channels/channels-section-schema';
import { startPushNotices } from '../channels/start-push-notices';
import { runInForceSeedAndWake } from '../seed/run-in-force-seed-and-wake';
import type { AnyPartDeclaration } from '../types';
import type { ServerPartValues } from './server-part-values';

export const channelsPartDeclarations: readonly AnyPartDeclaration<ServerPartValues>[] = [
  {
    // Removes the push subscriptions of a session that ends, and with a push section in the config
    // starts the notifier. It starts after the start record, so it sends nothing for earlier ones.
    name: 'push_notices',
    needs: ['inputs', 'server_parts', 'start_record'],
    uses: ['memory', 'definitions_exports', 'vault'],
    start: async (reader) => {
      const inputs = reader.get('inputs');
      const parts = reader.get('server_parts');
      const earlier = sessionHooks.list();

      sessionHooks.set([...earlier, buildPushSessionHook()]);

      await inputs.work.defer(() => {
        sessionHooks.set(earlier);
      });

      const push = parts.config.channels?.push;

      if (push === undefined) {
        return;
      }

      const privateKey = inputs.options.secrets.readSecretSetting(
        push.vapid_private_key,
        'channels.push.vapid_private_key',
      );

      if (!vapidPrivateKeySchema.safeParse(privateKey).success) {
        throw new Error(
          `channels.push.vapid_private_key is ${push.vapid_private_key}, and its settings entry is not a VAPID private key`,
        );
      }

      await startPushNotices({
        parts,
        push,
        vapidPrivateKey: privateKey,
        readUnsettledCount: reader.find('vault')?.service.readUnsettledCount ?? null,
        proposalParts: {
          readMemory: () => reader.find('memory'),
          findPrompts: () => ({
            readInForce: () => parts.inForce.read(),
            checkProposal: checkPromptProposal,
          }),
          runInForceSeed: () =>
            runInForceSeedAndWake(reader.find('server_parts'), reader.find('definitions_exports')),
        },
      });
    },
  },
];
