import { assemble } from '../assemble.ts';
import type { AssembleOptions } from '../assemble.ts';
import { host } from '../host.ts';
import type { App, Bundle, Client, Feature, Server } from '../types.ts';

type StartOptions = Omit<AssembleOptions<readonly []>, 'features' | 'admit'>;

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
    for (const resource of root.resources) {
      await life.take(() => resource);
    }

    const app = assemble({ ...options, features: root.features, admit: life.run });

    for (const attach of root.attach) {
      await attach(app, life);
    }

    return app;
  });
}
