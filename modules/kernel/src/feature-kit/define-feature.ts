import type { Migration } from '../core-tier/types.ts';
import type { FeatureKit, KitBinding, Scope, SubjectDecls, SubjectTypes } from '../types.ts';
import type { KitHandle } from './kit-key.ts';
import { kitKey } from './kit-key.ts';

export interface FeatureDefinition<Name extends string, Subjects extends SubjectDecls> {
  readonly name: Name;
  readonly subjects: Subjects;
  readonly migrations: readonly Migration[];
}

interface FeatureScope<Name extends string, Tables extends object, Subjects extends SubjectDecls> {
  readonly name: Name;
  readonly tables: Tables;
  readonly subjects: SubjectTypes<Name, Subjects>;
}

export function defineFeature<Tables extends object>() {
  return <const Name extends string, const Subjects extends SubjectDecls>(
    definition: FeatureDefinition<Name, Subjects>,
  ): FeatureKit<FeatureScope<Name, Tables, Subjects>> => buildKit(definition);
}

function buildKit<S extends Scope>(
  definition: FeatureDefinition<S['name'], SubjectDecls>,
): FeatureKit<S> {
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
    operation: (operation) => operation,
    projection: (projection) => projection,
    worker: (worker) => worker,
    feature: (parts) => ({
      [kitKey]: handle,
      name: definition.name,
      subjects: definition.subjects,
      operations: parts.operations,
      projections: parts.projections ?? [],
      inMemory: parts.inMemory ?? [],
      search: parts.search ?? [],
      workers: parts.workers ?? [],
      features: parts.features ?? null,
      usableBy: parts.usableBy ?? [],
    }),
    port:
      (impl) =>
      (wired, ...args) =>
        readBinding().runPort(wired, (tx) => impl(tx, ...args)),
    readPort:
      (impl) =>
      (wired, ...args) =>
        impl(readBinding().enterRead(wired), ...args),
    policy: (impl) => (wired, input) => impl(input, readBinding().enterRead(wired)),
  };
}
