import { isChanging } from '../authoring/changing-operations.ts';
import { KERNEL_SHORT_ID_PREFIXES, NAMESPACE_NAME, WORD_NAME } from '../constants.ts';
import type { InstalledOperation } from '../kernel-parts.ts';
import type { AnyFeature, AnyOperation } from '../types.ts';
import type { InstalledSource } from './create-installed-operations.ts';
import { isOperation } from './is-operation.ts';

export type CollectedFeatures =
  | {
      readonly kind: 'collected';
      readonly operations: ReadonlyMap<string, InstalledOperation>;
      readonly sources: readonly InstalledSource[];
      readonly shortIDPrefixes: ReadonlyMap<string, string>;
    }
  | { readonly kind: 'refused'; readonly issue: string };

// Checks every feature before anything migrates, so a wiring mistake fails start with nothing
// changed.
export function collectFeatures(features: readonly AnyFeature[]): CollectedFeatures {
  const names = new Set<string>();
  const operations = new Map<string, InstalledOperation>();

  const sources: InstalledSource[] = [];

  const prefixes = new Map<string, string>(
    Object.entries(KERNEL_SHORT_ID_PREFIXES).map(([local, prefix]) => [prefix, `kernel.${local}`]),
  );

  for (const feature of features) {
    const issue =
      findNameIssue(feature, names) ??
      findSubjectIssue(feature, prefixes) ??
      findProjectionIssue(feature) ??
      findWorkerIssue(feature) ??
      findOperationIssue(feature, operations, sources);

    if (issue !== null) {
      return { kind: 'refused', issue };
    }

    names.add(feature.name);
  }

  const shortIDPrefixes = new Map([...prefixes].map(([prefix, type]) => [type, prefix]));

  return { kind: 'collected', operations, sources, shortIDPrefixes };
}

const RESERVED_NAMES: ReadonlySet<string> = new Set([
  'events',
  'kernel',
  'sqlite',
  'storage',
  'system',
]);

function findNameIssue(feature: AnyFeature, names: ReadonlySet<string>): string | null {
  if (!NAMESPACE_NAME.test(feature.name)) {
    return `name the feature ${JSON.stringify(feature.name)} in lowercase letters and digits, starting with a letter`;
  }

  if (RESERVED_NAMES.has(feature.name)) {
    return `the feature name ${feature.name} is reserved`;
  }

  if (names.has(feature.name)) {
    return `two features are named ${feature.name}`;
  }

  return null;
}

const PREFIX = /^[a-z]$/u;

function findSubjectIssue(feature: AnyFeature, prefixes: Map<string, string>): string | null {
  for (const [local, declaration] of Object.entries(feature.subjects)) {
    const type = `${feature.name}.${local}`;

    if (!WORD_NAME.test(local)) {
      return `name the subject ${type} as ${feature.name}.<subject>, in lowercase words joined by hyphens`;
    }

    if (declaration.shortIDPrefix === undefined) {
      continue;
    }

    if (!PREFIX.test(declaration.shortIDPrefix)) {
      return `give the subject ${type} a short ID prefix of one lowercase letter`;
    }

    const holder = prefixes.get(declaration.shortIDPrefix);

    if (holder !== undefined) {
      return `${type} and ${holder} share the short ID prefix ${declaration.shortIDPrefix}`;
    }

    prefixes.set(declaration.shortIDPrefix, type);
  }

  return null;
}

// Any feature may read the log's record of each erasure, to drop what it derived from erased content.
const ERASED_KIND = 'events.erased';

function findProjectionIssue(feature: AnyFeature): string | null {
  const projectionNames = new Set<string>();

  for (const projection of [...feature.projections, ...feature.inMemory]) {
    if (projectionNames.has(projection.name)) {
      return `${feature.name} has two projections named ${projection.name}`;
    }

    projectionNames.add(projection.name);

    const stray = projection.kinds.find(
      (kind) => kind !== ERASED_KIND && !hasFeaturePrefix(kind, feature.name),
    );

    if (stray !== undefined) {
      return `name the event kind ${stray} of ${feature.name} as ${feature.name}.<event>, in lowercase words joined by hyphens`;
    }
  }

  return null;
}

function hasFeaturePrefix(name: string, featureName: string): name is `${string}.${string}` {
  const prefix = `${featureName}.`;

  return name.startsWith(prefix) && WORD_NAME.test(name.slice(prefix.length));
}

function findWorkerIssue(feature: AnyFeature): string | null {
  const workerNames = new Set<string>();

  for (const worker of feature.workers) {
    if (!WORD_NAME.test(worker.name)) {
      return `name the worker ${JSON.stringify(worker.name)} of ${feature.name} in lowercase words joined by hyphens`;
    }

    if (workerNames.has(worker.name)) {
      return `${feature.name} has two workers named ${worker.name}`;
    }

    workerNames.add(worker.name);

    if (!Number.isSafeInteger(worker.everyMs) || worker.everyMs <= 0) {
      return `set everyMs of the worker ${feature.name}/${worker.name} to a whole number of milliseconds above zero`;
    }

    const backOffMs = worker.backOffMs;

    if (backOffMs !== undefined && (!Number.isSafeInteger(backOffMs) || backOffMs <= 0)) {
      return `set backOffMs of the worker ${feature.name}/${worker.name} to a whole number of milliseconds above zero`;
    }
  }

  return null;
}

function findOperationIssue(
  feature: AnyFeature,
  operations: Map<string, InstalledOperation>,
  sources: InstalledSource[],
): string | null {
  for (const [name, operation] of Object.entries(feature.operations)) {
    if (!hasFeaturePrefix(name, feature.name)) {
      return `name the operation ${name} as ${feature.name}.<action>, in lowercase words joined by hyphens`;
    }

    if (isChanging(operation)) {
      sources.push({ row: name, feature: feature.name, source: operation });
      continue;
    }

    if (!isOperation(operation)) {
      return `give the operation ${name} a description, input and output schemas, and impact, describe and apply functions`;
    }

    if (hasSecretFields(operation) && operation.send !== undefined) {
      return `${name} keeps secret fields and declares a send; a send's later checks need its input and result whole, so move the secret to the send's own feature store`;
    }

    operations.set(name, {
      name,
      feature: feature.name,
      row: null,
      operation,
      effects: operation.effects ?? [name],
      outside: null,
      kernelImpact: null,
      storesResult: true,
    });
  }

  return null;
}

function hasSecretFields(operation: AnyOperation): boolean {
  return (operation.secret?.input?.length ?? 0) > 0 || (operation.secret?.output?.length ?? 0) > 0;
}
