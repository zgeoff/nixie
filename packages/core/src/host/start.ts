import type { ProjectionSync } from '@heynixie/events';
import { migrate } from '@heynixie/storage';
import { describeError } from '../describe-error.ts';
import { createRuntime } from '../runtime/create-runtime.ts';
import { systemClock } from '../system-clock.ts';
import type {
  AnyFeature,
  Failed,
  OperationsOf,
  Plan,
  Scope,
  StartStep,
  Started,
} from '../types.ts';
import { buildHost } from './build-host.ts';
import { collectRules } from './collect-rules.ts';
import { createHandleScope } from './create-handle-scope.ts';
import type { HandleScope } from './create-handle-scope.ts';
import { PARTIAL_STORE, readInstallation } from './read-installation.ts';

// The order is the guarantee: build opens the handles, then core checks the plan, the key ring and
// the installation, migrates, brings projections up to date, starts the workers and admits calls.
// A failure at any step closes every opened handle in reverse.
export async function start<const Features extends readonly AnyFeature[]>(
  build: (scope: Scope) => Promise<Plan<Features>>,
): Promise<Started<OperationsOf<Features>>> {
  const handles = createHandleScope();
  let plan: Plan<Features>;

  try {
    plan = await build(handles.scope);
  } catch (error) {
    return failStart(handles, 'build', error);
  }

  try {
    return await startPlan(plan, handles);
  } catch (error) {
    return failStart(handles, 'check', error);
  }
}

async function failStart(handles: HandleScope, step: StartStep, error: unknown): Promise<Failed> {
  const shutdown = await handles.close();

  const cleanup = shutdown.errors.length === 0 ? '' : ` (cleanup: ${shutdown.errors.join('; ')})`;

  return { kind: 'failed', step, error: describeError(error) + cleanup, closed: shutdown.closed };
}

const DEFAULT_POLICY_TIMEOUT_MS = 5000;
const DEFAULT_STOP_TIMEOUT_MS = 10_000;

function startPlan<Features extends readonly AnyFeature[]>(
  plan: Plan<Features>,
  handles: HandleScope,
): Promise<Started<OperationsOf<Features>>> {
  const store = plan.store;
  const clock = plan.clock ?? systemClock;
  const host = buildHost(plan.features, plan.keyRing, Object.keys(plan.policy));

  if (host.kind === 'refused') {
    return failStart(handles, 'check', host.issue);
  }

  const collected = collectRules(plan.policy, host.operations.keys());

  if (collected.kind === 'refused') {
    return failStart(handles, 'check', collected.issue);
  }

  const found = store.transaction((sql) => {
    const installation = readInstallation(store, sql);

    if (installation.kind === 'empty') {
      return { kind: 'refused' as const, issue: 'not-installed: run install first' };
    }

    if (installation.kind === 'partial') {
      return { kind: 'refused' as const, issue: `partial: ${PARTIAL_STORE}` };
    }

    const key = host.log.checkKeyRing(sql);

    if (key.kind !== 'matched') {
      return {
        kind: 'refused' as const,
        issue: `key-${key.kind}: the key ring does not open this log`,
      };
    }

    if (installation.kind === 'staged') {
      return {
        kind: 'refused' as const,
        issue: 'not-activated: an import staged this store and never activated it',
      };
    }

    // A bad restore can keep the installation and lose its actors. Without an owner no hold could
    // settle, so start refuses before any call or worker runs.
    if (sql.get("SELECT 1 FROM core_actors WHERE role = 'owner' LIMIT 1") === undefined) {
      return {
        kind: 'refused' as const,
        issue: 'no-owner: the installation has no owner actor; restore the actors from a backup',
      };
    }

    return { kind: 'found' as const, installationID: installation.installationID };
  });

  if (found.kind === 'refused') {
    return failStart(handles, 'check', found.issue);
  }

  try {
    const migrated = migrate(store, host.schemas, clock.now());

    if (migrated.kind === 'refused') {
      return failStart(
        handles,
        'migrate',
        `${migrated.owner}: ${migrated.reason}: ${migrated.detail}`,
      );
    }
  } catch (error) {
    return failStart(handles, 'migrate', error);
  }

  try {
    const synced = store.transaction((sql) => host.log.syncProjections(sql));

    if (synced.kind !== 'synced') {
      return failStart(handles, 'project', describeSyncFailure(synced));
    }
  } catch (error) {
    return failStart(handles, 'project', error);
  }

  handles.seal();

  const running = createRuntime<OperationsOf<Features>>({
    store,
    log: host.log,
    keyRing: plan.keyRing,
    operations: host.operations,
    features: plan.features,
    rules: collected.rules,
    clock,
    installationID: found.installationID,
    policyTimeoutMs: plan.policyTimeoutMs ?? DEFAULT_POLICY_TIMEOUT_MS,
    stopTimeoutMs: plan.stopTimeoutMs ?? DEFAULT_STOP_TIMEOUT_MS,
    handles,
  });

  return Promise.resolve(running);
}

// Names the projection, then the event the rebuild stopped at, then the cause, so an owner can find
// the damaged event.
function describeSyncFailure(synced: Exclude<ProjectionSync, { readonly kind: 'synced' }>): string {
  const projection = `${synced.kind}: ${synced.owner}/${synced.name}`;

  if (synced.kind !== 'failed') {
    return projection;
  }

  const event = synced.eventID === null ? '' : `: event ${synced.eventID}`;

  return `${projection}${event}: ${synced.detail}`;
}
