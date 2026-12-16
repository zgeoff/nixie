import { sessionHooks } from '@heynixie/api';
import { buildPushSessionHook } from '@heynixie/channels';
import { checkPromptProposal } from '@heynixie/definitions';
import { vapidPrivateKeySchema } from '../channels/channels-section-schema';
import { startPushNotices } from '../channels/start-push-notices';
import { startPushSend } from '../channels/start-push-send';
import { runInForceSeedAndWake } from '../seed/run-in-force-seed-and-wake';
import type { AnyPartDeclaration } from '../types';
import { harnessPush } from './harness-push';
import type { ServerPartValues } from './server-part-values';

// The web push sender, which starts ahead of the calls part that rings through it.
export const pushSendPartDeclarations: readonly AnyPartDeclaration<ServerPartValues>[] = [
  {
    // With a push section in the config, the web push sender that the notifier and a call's ring
    // share; null without one, so nothing sends a web push.
    name: 'push_send',
    needs: ['inputs', 'context'],
    start: async (reader) => {
      const inputs = reader.get('inputs');
      const push = inputs.options.config.channels?.push;

      if (push === undefined) {
        return null;
      }

      const privateKey = inputs.options.secrets.readSetting(
        push.vapid_private_key,
        'channels.push.vapid_private_key',
      );

      if (!vapidPrivateKeySchema.safeParse(privateKey).success) {
        throw new Error(
          `channels.push.vapid_private_key is ${push.vapid_private_key}, and its settings entry is not a VAPID private key`,
        );
      }

      const send = await startPushSend({
        push,
        vapidPrivateKey: privateKey,
        log: reader.get('context').apiContext.log,
        logEvent: inputs.options.log,
        cleanup: inputs.work,
        fetch: inputs.options.fetch,
      });

      // a harness's test build sends no push out of the process
      if (NIXIE_TEST_BUILD && inputs.options.harness !== undefined && harnessPush !== null) {
        return { ...send, sender: harnessPush.sender };
      }

      return send;
    },
  },
];

export const channelsPartDeclarations: readonly AnyPartDeclaration<ServerPartValues>[] = [
  {
    // Removes the push subscriptions of a session that ends, and with a push section in the config
    // starts the notifier. It starts after the start record, so it sends nothing for earlier ones.
    name: 'push_notices',
    needs: ['inputs', 'server_parts', 'start_record', 'push_send'],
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
      const send = reader.get('push_send');

      if (push === undefined || send === null) {
        return;
      }

      await startPushNotices({
        parts,
        push,
        send,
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
