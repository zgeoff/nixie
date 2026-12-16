import type { Clock } from '@heynixie/core';
import { fixedPolicy, memoryStore } from '@heynixie/fixtures';
import { mail, openFakeOutbox } from '@heynixie/mail';
import { plan, start } from '@heynixie/runtime';

const policy = fixedPolicy({ 'mail.send': 'allow', 'mail.sent': 'allow' }, 'deny');

// Mail on a clock with no model.
export function startHeadless(clock: Clock) {
  const store = memoryStore();
  const outbox = openFakeOutbox();
  const sender = { ...mail({ space: store.space('mail'), clock, outbox }), resources: [outbox] };

  return { ...start(plan({ store, policy, clock, features: [sender] })), outbox };
}
