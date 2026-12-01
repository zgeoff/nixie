// oxlint-disable new-cap -- oRPC names a procedure's typed errors by their upper-case codes
import { writePushSubscription } from '@heynixie/channels';
import { withWriteTransaction } from '@heynixie/log/records';
import { requireCaller } from '../memory/require-caller';
import type { APIContext } from '../types';
import { apiImplementer } from '../utils/api-implementer';
import { probeLiveIdentity } from '../utils/probe-live-identity';

export function createPushProcedures(context: APIContext) {
  return {
    readKey: apiImplementer.push.readKey.handler(async (options) => {
      await requireCaller(context, options.context.sessionToken, options.errors.UNAUTHORIZED);

      return { publicKey: context.settings.push?.publicKey ?? null };
    }),

    subscribe: apiImplementer.push.subscribe.handler(async (options) => {
      const caller = await requireCaller(
        context,
        options.context.sessionToken,
        options.errors.UNAUTHORIZED,
      );

      if (context.settings.push === undefined) {
        throw options.errors.NOT_CONFIGURED();
      }

      const subscription = options.input;

      // the session is probed in the write transaction, so a revoke that commits after the check
      // above, and deleted this session's subscriptions, leaves no row behind
      const isStored = await withWriteTransaction(context.log.writer, async (tx) => {
        if (!(await probeLiveIdentity(tx, context, caller.identityID))) {
          return false;
        }

        await writePushSubscription(tx, {
          identityID: caller.identityID,
          endpoint: subscription.endpoint,
          p256dh: subscription.keys.p256dh,
          auth: subscription.keys.auth,
          nowMs: context.clock.now(),
        });

        return true;
      });

      if (!isStored) {
        throw options.errors.UNAUTHORIZED();
      }

      return {};
    }),
  };
}
