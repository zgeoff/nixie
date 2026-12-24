import type { WriteTransaction } from '@heynixie/storage';
import invariant from 'tiny-invariant';
import type { EventLog, Store } from '../core-tier/types.ts';
import { startKernelHost } from '../host/start-host.ts';
import type {
  ActionResult,
  Actor,
  Feature,
  HostPlan,
  ImportedActor,
  KernelPlan,
  Service,
} from '../types.ts';
import { activateImportAt } from './activate-import.ts';
import { buildHeldInstallation } from './build-held-installation.ts';
import type { HeldInstallation } from './installation-key.ts';
import { hasEveryRole } from './open-installation.ts';
import type { InstallationParts, InstallationRefused } from './open-installation.ts';
import { readInstallationState } from './read-installation.ts';
import type { ImportSummary } from './read-installation.ts';
import { resolveKernelInstallation } from './resolve-kernel-installation.ts';
import { stageFeatures } from './stage-features.ts';

// What an import may do to the installation it fills, while nothing fires or sends.
export interface ImportInto<Role extends string = string> {
  // Acts as one of the installation's roles, by its role name, such as owner. An operation that
  // declares a send is unreachable.
  readonly act: (role: Role, operation: string, input: unknown) => Promise<ActionResult>;

  // Runs work in one write transaction with the log, such as to write old events with their own
  // times. Only an import writes this way.
  readonly write: <T>(work: (tx: WriteTransaction, log: EventLog) => Promise<T>) => Promise<T>;
}

// One import of a new installation, such as its starter rules. It knows no store.
export type Import<Role extends string = string> = (into: ImportInto<Role>) => Promise<void>;

interface BuiltInstallation<
  Role extends string,
  Features extends readonly Feature[],
  Services extends readonly Service[],
> {
  readonly plan: HostPlan<Features, Services>;

  // Runs in order, each after the last ends.
  readonly imports: readonly Import<Role>[];
}

export interface Creation<
  Role extends string,
  Features extends readonly Feature[],
  Services extends readonly Service[],
> extends InstallationParts<Role> {
  // The distribution for the installation's actors, built before any import runs. The imports take the
  // actors as values from it.
  readonly build: (
    actors: Readonly<Record<Role, Actor>>,
  ) => BuiltInstallation<Role, Features, Services>;

  // Actors to keep with these IDs, such as those of an imported log. Every other role gets a new
  // ID.
  readonly importedActors?: readonly ImportedActor[];

  // What activation keeps beside the installation, read once in the activation commit after every
  // import has run. Only an import passes it.
  readonly summary?: () => ImportSummary | null;
}

export interface CreationPoints {
  // Test-only: runs once the store is staged, before any feature's table is made.
  readonly afterStaging?: () => Promise<void>;

  // Test-only: runs inside the activation's transaction, after its writes and before the commit.
  readonly beforeCommit?: () => Promise<void>;
}

export type CreatedInstallation<Role extends string> =
  | {
      readonly kind: 'created';
      readonly id: string;
      readonly actors: Readonly<Record<Role, Actor>>;
    }
  | InstallationRefused;

// Fills a new installation on an empty store and switches it on in one commit. A refused, failed or
// killed import leaves the store staged, which every start refuses. Takes the store over, and
// closes it before it returns.
export function createInstallation<
  const Role extends string,
  const Features extends readonly Feature[],
  const Services extends readonly Service[] = readonly [],
>(store: Store, creation: Creation<Role, Features, Services>): Promise<CreatedInstallation<Role>> {
  return createInstallationAt(store, creation, {});
}

export async function createInstallationAt<
  const Role extends string,
  const Features extends readonly Feature[],
  const Services extends readonly Service[] = readonly [],
>(
  store: Store,
  creation: Creation<Role, Features, Services>,
  points: CreationPoints,
): Promise<CreatedInstallation<Role>> {
  try {
    return await runCreation(buildHeldInstallation(store, creation, null), creation, points);
  } finally {
    await store.close();
  }
}

async function runCreation<
  const Role extends string,
  const Features extends readonly Feature[],
  const Services extends readonly Service[],
>(
  held: HeldInstallation,
  creation: Creation<Role, Features, Services>,
  points: CreationPoints,
): Promise<CreatedInstallation<Role>> {
  const resolved = await resolveKernelInstallation(held, 'stage', creation.importedActors ?? []);

  if (resolved.kind === 'refused') {
    return resolved;
  }

  await points.afterStaging?.();

  const actors = Object.fromEntries(resolved.actors);

  invariant(hasEveryRole(actors, creation.roles), 'every declared role keeps an actor');

  const built = creation.build(actors);

  // The host this makes for the imports stops before activation, which still needs the store.
  const plan: KernelPlan<Features, Services> = {
    ...built.plan,
    store: { ...held.store, close: () => Promise.resolve() },
    keyRing: held.keyRing,
    clock: held.clock,
    ids: held.ids,
    actors: held.roles,
  };

  const staged = await stageFeatures(plan);

  if (staged.kind === 'refused') {
    return staged;
  }

  const imported = await runImports(plan, built.imports, actors);

  if (imported !== null) {
    return imported;
  }

  const activated = await activateImportAt(
    { store: held.store, clock: held.clock, actors: held.roles },
    creation.summary ?? (() => null),
    points,
  );

  if (activated.kind === 'refused') {
    return activated;
  }

  return { kind: 'created', id: activated.installationID, actors };
}

// Runs each import on a host over the staged store, with no worker and no send, and stops it after
// the last, or after a throw, which comes out unchanged.
async function runImports<Role extends string>(
  plan: KernelPlan<readonly Feature[]>,
  imports: readonly Import<Role>[],
  actors: Readonly<Record<Role, Actor>>,
): Promise<InstallationRefused | null> {
  if (imports.length === 0) {
    return null;
  }

  const started = await startKernelHost(plan, { step: 'conversion', workers: 'manual' });

  if (started.result.kind === 'refused' || started.opened === null || started.log === null) {
    invariant(started.result.kind === 'refused', 'a started host has its kernel and its log');

    return started.result;
  }

  const host = started.result.host;
  const context = started.opened.context;
  const log = started.log;

  const into: ImportInto<Role> = {
    // Only the operation asked for, so two operations elsewhere that share a tool name never stop
    // an import, and one the host left out, such as one that declares a send, answers unreachable.
    act: (role, operation, input) =>
      context.operations.get(operation) === undefined
        ? Promise.resolve({ kind: 'unreachable', operation })
        : host.capability(actors[role], [operation]).actByName(operation, input),
    write: (work) =>
      context.store.withWriteTransaction(async (tx) => {
        const state = await readInstallationState(tx);

        if (state !== 'staged') {
          throw new Error('the installation is no longer staged, so no import may write to it');
        }

        return work(tx, log);
      }),
  };

  try {
    for (const run of imports) {
      await run(into);
    }
  } finally {
    await host.stop({ graceMs: 0 });
  }

  return null;
}
