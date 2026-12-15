import type { Clock, Evaluate, Policy, Store } from '@heynixie/core';
import { assemble } from '@heynixie/core';
import { notebook } from '@heynixie/notebook';
import { reminders } from '@heynixie/reminders';

interface PersonalDependencies {
  store: Store;
  clock: Clock;
  policy: Policy;
  evaluate?: Evaluate;
}

// The personal distribution without voice: notes and reminders, joined only by the caller's program.
export function assemblePersonal(dependencies: PersonalDependencies) {
  const notes = notebook(dependencies.store.space('notes'));
  const tasks = reminders(dependencies.store.space('reminders'), dependencies.clock);
  const evaluator = dependencies.evaluate === undefined ? {} : { evaluate: dependencies.evaluate };

  return assemble({ policy: dependencies.policy, features: [notes, tasks], ...evaluator });
}
