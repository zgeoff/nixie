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

    if (pushStore.calls.failuresLeft > 0) {
      pushStore.calls.failuresLeft -= 1;
      throw new Error('the mock stores no subscription');
    }

    const input = options.input;

    // an endpoint that the mock already holds gets its keys replaced, as the server does
    await pushStore.subscriptions.delete((query) =>
      query.where((row) => row.endpoint === input.endpoint),
    );

    await pushStore.subscriptions.create({
      endpoint: input.endpoint,
      p256dh: input.keys.p256dh,
      auth: input.keys.auth,
    });

    return {};
  }),
};
