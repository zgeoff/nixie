import type { Clock } from '@heynixie/clock';
import type { CodingAdapter, CodingContext, CodingRunner } from '@heynixie/coding';
import { buildCodingRunner, buildCodingSettings, buildStartCursorStore } from '@heynixie/coding';
import { buildATCAdapter } from '@heynixie/coding-atc';
import type { Secrets } from '@heynixie/credentials';
import type { Logger } from '@heynixie/logger';
import type { TasksContext } from '@heynixie/tasks/task';
import invariant from 'tiny-invariant';
import type { DeploymentConfig } from '../deployment/deployment-config-schema';

export interface ServerCodingOptions {
  readonly config: Pick<DeploymentConfig, 'coding' | 'owner'>;
  readonly secrets: Pick<Secrets, 'resolveCredential' | 'readFileValue'>;
  readonly log: Logger;

  // stamps each start cursor the adapter writes
  readonly clock: Pick<Clock, 'now'>;

  // a test build's gateway, in place of the configured one
  readonly testGatewayURL: string | null;
}

type BoundTasks = Omit<TasksContext, 'runners'>;

export interface ServerCoding {
  readonly adapter: CodingAdapter;
  readonly context: CodingContext;
  readonly runner: CodingRunner;

  // Gives the context the tasks context. The registry that the tasks context holds names the
  // coding runner, and the runner reads that context, so the context comes after the runner.
  readonly bindTasks: (tasks: BoundTasks) => void;
}

// The coding runner and its adapter, or null when the config has no `coding` section, which turns
// coding off.
export function createServerCoding(options: ServerCodingOptions): ServerCoding | null {
  const coding = options.config.coding;

  if (coding === undefined) {
    return null;
  }

  const atc = coding.atc;

  const tokenRef = options.secrets.resolveCredential({
    class: 'connector',
    reference: atc.token,
    configKey: 'coding.atc.token',
  });

  invariant(tokenRef !== null, 'the resolver stops at a missing connector entry');

  const token = options.secrets.readFileValue(tokenRef);
  const settings = buildCodingSettings(coding);
  const bound: { tasks: BoundTasks | null } = { tasks: null };

  const context: CodingContext = {
    get tasks() {
      invariant(bound.tasks !== null, 'the coding runner ran before the server bound its context');

      return bound.tasks;
    },
    settings,
    logEvent: options.log,
    ownerName: options.config.owner.name,
  };

  const adapter = buildATCAdapter({
    url: options.testGatewayURL ?? atc.url,
    token,
    targets: settings.targets,
    log: options.log,
    cursors: buildStartCursorStore(context, 'atc', () => options.clock.now()),

    // a gateway double changes a session's state when a check asks it to, so the read comes soon
    ...(options.testGatewayURL === null ? {} : { stateReadMs: 1000 }),
  });

  options.log('coding.configured', { adapter: adapter.id, principal: atc.principal });

  return {
    adapter,
    context,
    runner: buildCodingRunner(context, adapter),
    bindTasks: (tasks) => {
      bound.tasks = tasks;
    },
  };
}
