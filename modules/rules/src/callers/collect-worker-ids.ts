import type { WiredRead } from '@heynixie/kernel';
import { FEATURE_ACTOR_PREFIX } from './constants.ts';

type Installed = ReturnType<WiredRead['readInstalled']>;

interface NamedWork {
  readonly operations: readonly Pick<Installed['operations'][number], 'operation'>[];
  readonly works: ReadonlySet<string>;
}

// The actor ID that the worker of each installed feature acts as. Each operation and each piece of
// work is named for its feature, as in garden.water.
export function collectWorkerIDs(installed: NamedWork): ReadonlySet<string> {
  const names = [...installed.operations.map((listed) => listed.operation), ...installed.works];

  return new Set(names.map((name) => `${FEATURE_ACTOR_PREFIX}${name.split('.', 1).join('')}`));
}
