import type { Clock, Store } from '@heynixie/core';
import { bundle } from '@heynixie/core';
import { notebook } from '@heynixie/notebook';
import { reminders } from '@heynixie/reminders';

interface PersonalDependencies {
  store: Store;
  clock: Clock;
}

// The personal distribution without voice: notes and reminders, joined only by the caller's program.
// It owns the store, so start closes it last.
export function personal(dependencies: PersonalDependencies) {
  const notes = notebook(dependencies.store.space('notes'));
  const tasks = reminders(dependencies.store.space('reminders'), dependencies.clock);

  return bundle({ features: [notes, tasks], resources: [dependencies.store] });
}
