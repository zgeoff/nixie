import { mockImplementer } from './mock-implementer';
import { pushStore } from './push-store';
import { requireMockSession } from './require-mock-session';

const push = mockImplementer.push;

export const mockPushProcedures = {
  readKey: push.readKey.handler((options) => {
    requireMockSession(options.context.sessionToken, options.errors.UNAUTHORIZED);

    return { publicKey: pushStore.keys.publicKey };
  }),

  subscribe: push.subscribe.handler(async (options) => {
    requireMockSession(options.context.sessionToken, options.errors.UNAUTHORIZED);

    const input = options.input;

    await pushStore.subscriptions.create({
      endpoint: input.endpoint,
      p256dh: input.keys.p256dh,
      auth: input.keys.auth,
    });

    return {};
  }),
};
