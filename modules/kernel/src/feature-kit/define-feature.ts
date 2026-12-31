import type { EventMigration, Migration } from '../core-tier/types.ts';
import type {
  FeatureKit,
  KitBinding,
  NamedUses,
  Scope,
  ServiceUse,
  SubjectDecls,
  SubjectTypes,
} from '../types.ts';
import type { KitHandle } from './kit-key.ts';
import { kitKey } from './kit-key.ts';

export interface FeatureDefinition<Name extends string, Subjects extends SubjectDecls, Uses> {
  readonly name: Name;
  readonly subjects: Subjects;
  readonly migrations: readonly Migration[];

  // Each rewrites the feature's stored events to today's shape. Add one only at the end.
  readonly eventMigrations?: readonly EventMigration[];

  // The services it uses, each under the name its code reads it by from kit.uses.
  readonly uses?: Uses;
}

interface FeatureScope<Name extends string, Tables extends object, Subjects extends SubjectDecls> {
  readonly name: Name;
  readonly tables: Tables;
  readonly subjects: SubjectTypes<Name, Subjects>;
}

export function defineFeature<Tables extends object>() {
  return <
    const Name extends string,
    const Subjects extends SubjectDecls,
    Uses extends NamedUses<FeatureScope<Name, Tables, Subjects>> = Record<string, never>,
  >(
    definition: FeatureDefinition<Name, Subjects, Uses>,
  ): FeatureKit<FeatureScope<Name, Tables, Subjects>, Uses> =>
    buildKit<FeatureScope<Name, Tables, Subjects>, Uses>(definition);
}

function buildKit<S extends Scope, Uses extends NamedUses<S>>(
  definition: FeatureDefinition<S['name'], SubjectDecls, Uses>,
): FeatureKit<S, Uses> {
  const uses = toUses(definition.uses);
  const recordsUse: string[] = [];
  let binding: KitBinding<S> | null = null;

  const readBinding = (): KitBinding<S> => {
    if (binding === null) {
      throw new Error(`the ${definition.name} feature is not installed, so its ports cannot run`);
    }

    return binding;
  };

  const handle: KitHandle<S> = {
    name: definition.name,
    subjects: definition.subjects,
    migrations: definition.migrations,
    eventMigrations: definition.eventMigrations ?? [],
    recordsUse,
    bind: (next) => {
      if (binding !== null) {
        throw new Error(`the ${definition.name} feature is already installed in a running host`);
      }

      binding = next;

      return () => {
        binding = null;
      };
    },
  };

  return {
    name: definition.name,
    uses,
    operation: (operation) => operation,
    projection: (projection) => projection,
    worker: (worker) => worker,
    feature: (parts) => ({
      [kitKey]: handle,
      name: definition.name,
      about: parts.about ?? null,
      subjects: definition.subjects,
      operations: parts.operations,
      projections: parts.projections ?? [],
      inMemory: parts.inMemory ?? [],
      workers: parts.workers ?? [],
      uses: Object.values(uses).flatMap((use) => collectUses(use)),
      features: parts.features ?? null,
      usableBy: parts.usableBy ?? [],
    }),
    port: (impl, options) => {
      recordsUse.push(...(options?.recordsUse ?? []));

      return (wired, ...args) =>
        readBinding().runPort(wired, (tx) => impl(tx, ...args), options?.recordsUse);
    },
    readPort:
      (impl) =>
      (wired, ...args) =>
        impl(readBinding().enterRead(wired), ...args),
    policy: (impl) => (wired, input) => impl(input, readBinding().enterPolicy(wired)),
    policyPort:
      (impl) =>
      (wired, ...args) =>
        impl(readBinding().enterPolicy(wired), ...args),
  };
}

// A use, and each use of another service that it runs on.
function collectUses<S extends Scope>(use: ServiceUse<string, S>): ServiceUse<string, S>[] {
  return [use, ...(use.runsOn === undefined ? [] : collectUses(use.runsOn))];
}

// A definition that names no uses has the empty type for them, which an empty object fills.
function toUses<Uses extends object>(uses: Uses | undefined): Uses;

function toUses(uses: object | undefined): object {
  return uses ?? {};
}
