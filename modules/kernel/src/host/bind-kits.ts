import type { ActionsEnv } from '../act/types.ts';
import type { EventLog, WriteTransaction } from '../core-tier/types.ts';
import { isDeclined } from '../feature-kit/declined.ts';
import type { Declined } from '../feature-kit/declined.ts';
import { kitKey } from '../feature-kit/kit-key.ts';
import { serviceUseMark } from '../feature-kit/service-use-mark.ts';
import type { FeatureTxScope } from '../kernel-parts.ts';
import { buildFeatureReadTx } from '../transactions/build-feature-read-tx.ts';
import { buildFeatureWriteTx } from '../transactions/build-feature-write-tx.ts';
import { buildNarrowTx } from '../transactions/build-narrow-tx.ts';
import { buildTxScope } from '../transactions/build-tx-scope.ts';
import type { WiredFacts } from '../transactions/create-wired-registry.ts';
import type {
  AnyScope,
  Clock,
  Feature,
  IDSource,
  KitBinding,
  Service,
  ServiceAccess,
  WiredRead,
  WriteTx,
} from '../types.ts';

export interface KitBindingDeps {
  readonly env: ActionsEnv;
  readonly log: EventLog;
  readonly ids: IDSource;
  readonly clock: Clock;
}

// Binds each feature's ports to this host. A port runs in a savepoint of its caller's transaction,
// so a port that declines rolls back only its own writes. A kit that refuses to bind, as one
// installed in another running host does, releases the kits bound before it.
export function bindKits(features: readonly Feature[], deps: KitBindingDeps): (() => void)[] {
  const releases: (() => void)[] = [];

  try {
    for (const feature of features) {
      releases.push(bindKit(feature, deps));
    }
  } catch (error) {
    for (const release of releases) {
      release();
    }

    throw error;
  }

  return releases;
}

function bindKit(feature: Feature, deps: KitBindingDeps): () => void {
  return feature[kitKey].bind(buildKitBinding(feature.name, deps));
}

function buildKitBinding(feature: string, deps: KitBindingDeps): KitBinding<AnyScope> {
  const scopeOf = (wired: WiredRead, recordsUse: readonly string[] = []): FeatureTxScope =>
    buildPortScope(feature, deps, deps.env.wired.readFacts(wired), recordsUse);

  const enterRead = (wired: WiredRead) =>
    buildFeatureReadTx(deps.env.wired.readRead(wired), scopeOf(wired));

  return {
    runPort: (wired, work, recordsUse) =>
      runPortWork(deps.env.wired.readWrite(wired), scopeOf(wired, recordsUse), work),
    enterRead,
    enterPolicy: (wired) => ({
      ...enterRead(wired),
      readShortID: (subject) => deps.log.readShortID(deps.env.wired.readRead(wired), subject),
    }),
  };
}

// Binds each feature's service uses to that feature's own scope, as far as the service's access
// goes, so a service runs the feature's code as the feature, in a savepoint of the caller's
// transaction. A use that refuses to bind releases the uses bound before it.
export function bindUses(
  features: readonly Feature[],
  services: readonly Service[],
  deps: KitBindingDeps,
): (() => void)[] {
  const access = new Map(services.map((service) => [service.key, service.access]));

  const releases: (() => void)[] = [];

  try {
    for (const feature of features) {
      for (const use of feature.uses) {
        const binding = buildServiceBinding(
          use.service,
          access.get(use.service) ?? {},
          buildKitBinding(feature.name, deps),
        );

        releases.push(use[serviceUseMark].bind({ feature: feature.name, ...binding }));
      }
    }
  } catch (error) {
    for (const release of releases) {
      release();
    }

    throw error;
  }

  return releases;
}

// The feature's binding, with each transaction narrowed to what the service's access picks.
function buildServiceBinding(
  service: string,
  access: ServiceAccess,
  binding: KitBinding<AnyScope>,
): Pick<KitBinding<AnyScope>, 'runPort' | 'enterRead'> {
  return access === 'feature-code'
    ? { runPort: binding.runPort, enterRead: binding.enterRead }
    : {
        runPort: (wired, work) =>
          binding.runPort(wired, (tx) => work(buildNarrowTx(service, tx, access.write))),
        enterRead: (wired) => buildNarrowTx(service, binding.enterRead(wired), access.read),
      };
}

// A port acts as its caller: the caller's actor and time, and inside an action, the action's reads
// and writes, so Activity includes what the port opened or changed.
export function buildPortScope(
  feature: string,
  deps: KitBindingDeps,
  facts: WiredFacts | null = null,
  recordsUse: readonly string[] = [],
): FeatureTxScope {
  return buildTxScope(deps, {
    feature,
    actorID: facts?.actorID ?? `system/${feature}`,
    nowMs: facts?.nowMs ?? deps.clock.now(),
    reads: facts?.reads ?? null,
    writes: facts?.writes ?? null,
    recorded: facts?.recorded ?? null,
    forgotten: facts?.forgotten ?? null,
    actionID: facts?.actionID ?? null,
    recordsUse,
  });
}

async function runPortWork<R>(
  tx: WriteTransaction,
  scope: FeatureTxScope,
  work: (tx: WriteTx<AnyScope>) => Promise<R | Declined<R>>,
): Promise<R> {
  const declinedWith: { readonly value: R }[] = [];
  const writesBefore = scope.writes?.length ?? 0;
  const forgottenBefore = scope.forgotten?.length ?? 0;

  try {
    return await tx.withSavepoint(
      async (inner) => {
        const answer = await work(buildFeatureWriteTx(inner, scope));

        if (isDeclined(answer)) {
          declinedWith.push({ value: answer.value });
          throw new PortDeclinedError();
        }

        return answer;
      },
      { covers: true },
    );
  } catch (error) {
    // The savepoint rolled the port's work back, so the action wrote and forgot none of its subjects.
    scope.writes?.splice(writesBefore);
    scope.forgotten?.splice(forgottenBefore);
    const [declined] = declinedWith;

    if (error instanceof PortDeclinedError && declined !== undefined) {
      return declined.value;
    }

    throw error;
  }
}

// Carries a declined port's rollback out of its savepoint; the port's answer goes back as a value.
class PortDeclinedError extends Error {
  constructor() {
    super('the port declined');

    this.name = 'PortDeclinedError';
  }
}
