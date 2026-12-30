import type { WiredRead } from '@heynixie/kernel';
import { FEATURE_ACTOR_PREFIX } from './constants.ts';

type Installed = ReturnType<WiredRead['readInstalled']>;

interface NamedWork {
  readonly operations: readonly Pick<Installed['operations'][number], 'operation' | 'broughtBy'>[];
  readonly works: ReadonlySet<string>;
}

// The actor ID that the worker of each installed feature acts as. Each operation and each piece of
// work is named for its feature, as in garden.water. An operation that another feature brought, such as
// a connected server's tool, is named for the server, which has no worker.
export function collectWorkerIDs(installed: NamedWork): ReadonlySet<string> {
  const own = installed.operations.filter((listed) => listed.broughtBy === undefined);
  const names = [...own.map((listed) => listed.operation), ...installed.works];

  return new Set(names.map((name) => `${FEATURE_ACTOR_PREFIX}${name.split('.', 1).join('')}`));
}
