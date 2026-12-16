import { assemble } from '../assemble.ts';
import type { AssembleOptions } from '../assemble.ts';
import { host } from '../host.ts';
import type { App, Bundle, Client, Closable, Feature, Life, Server } from '../types.ts';

type StartOptions = Pick<AssembleOptions<readonly []>, 'policy' | 'evaluate'>;

// resources a running or stopped start owns; a second start of them would close them under the first
const owned = new WeakSet<Closable>();

// Hosts a root bundle: takes its resources, assembles its features under the root policy with every
// run admitted by the host, then runs each attach hook. A stop or a failed startup closes the
// resources in reverse order, as the host does for anything it takes.
export function start<L extends Feature>(
  root: Bundle<object, L>,
  options: StartOptions,
): Server<App<Client<readonly L[]>>>;

export function start(
  root: Bundle,
  options: StartOptions,
): Server<App<Client<readonly Feature[]>>> {
  return host(async (life) => {
    const foreign = root.resources.filter((resource) => owned.has(resource));
    const mine = root.resources.filter((resource) => !owned.has(resource));

    for (const resource of mine) {
      owned.add(resource);
    }

    await takeResources(life, mine);

    if (foreign.length > 0) {
      throw new Error('a resource of this root belongs to another start; build a new root');
    }

    const evaluator = options.evaluate === undefined ? {} : { evaluate: options.evaluate };

    const app = assemble({
      policy: options.policy,
      ...evaluator,
      features: root.features,
      admit: life.run,
    });

    for (const attach of root.attach) {
      await attach(app, life);
    }

    return app;
  });
}

// A stop can arrive before every resource is taken. The host closes what it took; this closes the
// rest, last first, and reports their close errors beside the stop.
async function takeResources(life: Life, resources: readonly Closable[]): Promise<void> {
  const taken = new Set<Closable>();

  try {
    for (const resource of resources) {
      await life.take(() => {
        taken.add(resource);

        return resource;
      });
    }
  } catch (error) {
    const untaken = resources.filter((resource) => !taken.has(resource)).toReversed();

    const closeErrors = await closeResources(untaken);

    throw closeErrors.length === 0
      ? error
      : new AggregateError(
          [error, ...closeErrors],
          'startup stopped and a resource failed to close',
        );
  }
}

async function closeResources(resources: readonly Closable[]): Promise<unknown[]> {
  const errors: unknown[] = [];

  for (const resource of resources) {
    try {
      await resource.close();
    } catch (closeError) {
      errors.push(closeError);
    }
  }

  return errors;
}
