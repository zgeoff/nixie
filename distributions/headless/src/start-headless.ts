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

  return { ...start(plan({ store, policy, clock, features: [sender] })), outbox };
}

type HeadlessApp = Awaited<ReturnType<typeof startHeadless>['ready']>;

// The scheduler may only send, and the owner may only read what was sent.
export function buildHeadlessCallers(app: HeadlessApp, clock: Clock) {
  const ticker = app.forActor(scheduler, ['mail.send']);

  return {
    caller: app.forActor(owner, ['mail.sent']),
    owner: app.owner,
    tick: () =>
      ticker.run((api) =>
        api.mail.send({
          to: 'owner@example.test',
          subject: 'Daily digest',
          body: `Digest for ${clock.now().toISOString()}`,
        }),
      ),
  };
}
