import type { Clock, Evaluate, Policy, Store } from '@heynixie/core';
import { knowledge } from '@heynixie/knowledge';
import { reminders } from '@heynixie/reminders';
import { bundle, plan } from '@heynixie/runtime';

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
  const personal = bundle({ features: [knowledge(store), schedule(store, dependencies.clock)] });

  return plan({
    store,
    policy: dependencies.policy,
    evaluate: dependencies.evaluate,
    features: [personal],
  });
}

function schedule(store: Store, clock: Clock) {
  return bundle({ features: [reminders(store.space('reminders'), clock)] });
}
