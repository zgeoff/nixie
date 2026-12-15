import type { Clock } from '@heynixie/core';
import { assemble, host } from '@heynixie/core';
import { fixedPolicy, openMemoryStore } from '@heynixie/fixtures';
import { mail, openFakeOutbox } from '@heynixie/mail';

const policy = fixedPolicy({ 'mail.send': 'allow', 'mail.sent': 'allow' }, 'deny');
const scheduler = { id: 'scheduler', role: 'system' };
const owner = { id: 'owner', role: 'owner' };

export function startHeadless(clock: Clock) {
  return host(async (life) => {
    const store = await life.take(openMemoryStore);
    const outbox = await life.take(openFakeOutbox);

    const app = assemble({
      policy,
      clock,
      features: [mail({ space: store.space('mail'), clock, outbox })],
      admit: life.run,
    });

    const ticker = app.forActor(scheduler, ['mail.send']);

    return {
      caller: app.forActor(owner, ['mail.sent']),
      owner: app.owner,
      outbox,
      tick: () =>
        life.run(() =>
          ticker.run((api) =>
            api.mail.send({
              to: 'owner@example.test',
              subject: 'Daily digest',
              body: `Digest for ${clock.now().toISOString()}`,
            }),
          ),
        ),
    };
  });
}
