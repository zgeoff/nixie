import type { Clock } from '@heynixie/core';
import { fixedPolicy, memoryStore } from '@heynixie/fixtures';
import { mail, openFakeOutbox } from '@heynixie/mail';
import { plan, start } from '@heynixie/runtime';

const policy = fixedPolicy({ 'mail.send': 'allow', 'mail.sent': 'allow' }, 'deny');
const scheduler = { id: 'scheduler', role: 'system' };
const owner = { id: 'owner', role: 'owner' };

// Mail on a clock with no model. The outbox is a resource of the mail leaf, so start opens it
// after the store and a stop closes it before the store.
export function startHeadless(clock: Clock) {
  const store = memoryStore();
  const outbox = openFakeOutbox();
  const sender = { ...mail({ space: store.space('mail'), clock, outbox }), resources: [outbox] };
  const server = start(plan({ store, policy, clock, features: [sender] }));

  const ready = (async () => {
    const app = await server.ready;

    const ticker = app.forActor(scheduler, ['mail.send']);

    return {
      caller: app.forActor(owner, ['mail.sent']),
      owner: app.owner,
      outbox,
      tick: () =>
        ticker.run((api) =>
          api.mail.send({
            to: 'owner@example.test',
            subject: 'Daily digest',
            body: `Digest for ${clock.now().toISOString()}`,
          }),
        ),
    };
  })();

  return { ready, stop: server.stop };
}
