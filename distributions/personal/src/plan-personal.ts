import type { Clock, Evaluate, Policy, Store } from '@heynixie/core';
import { knowledge } from '@heynixie/knowledge';
import { reminders } from '@heynixie/reminders';
import { plan } from '@heynixie/runtime';

interface PersonalDependencies {
  store: Store;
  clock: Clock;
  policy: Policy;
  evaluate?: Evaluate;
}

// The personal assistant without voice: the shared notebook and reminders, joined only by the
// caller's program. Planning opens nothing.
export function planPersonal(dependencies: PersonalDependencies) {
  const store = dependencies.store;
  const reminderList = reminders(store.space('reminders'), dependencies.clock);

  return plan({
    store,
    policy: dependencies.policy,
    evaluate: dependencies.evaluate,
    features: [knowledge(store), reminderList],
  });
}
