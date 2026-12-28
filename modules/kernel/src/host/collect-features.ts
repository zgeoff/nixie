import { KERNEL_SHORT_ID_PREFIXES, NAMESPACE_NAME, WORD_NAME } from '../constants.ts';
import { kitKey } from '../feature-kit/kit-key.ts';
import type { InstalledOperation, KernelContext } from '../kernel-parts.ts';
import type { AnyScope, Feature, Worker } from '../types.ts';
import { collectWorks } from './collect-works.ts';
import { findDeclaredIssue } from './find-declared-issue.ts';
import { findRecordsUseIssue } from './find-records-use-issue.ts';
import { findWorkIssue } from './find-work-issue.ts';
import { hasSecretFields } from './has-secret-fields.ts';
import { isOperation } from './is-operation.ts';

export type CollectedFeatures =
  | {
      readonly kind: 'collected';
      readonly operations: ReadonlyMap<string, InstalledOperation>;
      readonly shortIDPrefixes: ReadonlyMap<string, string>;
      readonly forgetKinds: KernelContext['forgetKinds'];
    }
  | { readonly kind: 'refused'; readonly issue: string };

// Checks every feature before anything migrates, so a wiring mistake fails start with nothing
// changed.
export function collectFeatures(features: readonly Feature[]): CollectedFeatures {
  const names = new Set<string>();
  const operations = new Map<string, InstalledOperation>();

  const prefixes = new Map<string, string>(
    Object.entries(KERNEL_SHORT_ID_PREFIXES).map(([local, prefix]) => [prefix, `kernel.${local}`]),
  );

  for (const feature of features) {
    const issue =
      findNameIssue(feature, names) ??
      findSubjectIssue(feature, prefixes) ??
      findProjectionIssue(feature) ??
      findWorkerIssue(feature) ??
      findRecordsUseIssue(feature.name, `a port of ${feature.name}`, feature[kitKey].recordsUse) ??
      findOperationIssue(feature, operations);

    if (issue !== null) {
      return { kind: 'refused', issue };
    }

    names.add(feature.name);
  }

  const workIssue = findWorkIssue(collectWorks(features, []), [...operations.values()]);

  if (workIssue !== null) {
    return { kind: 'refused', issue: workIssue };
  }

  const shortIDPrefixes = new Map([...prefixes].map(([prefix, type]) => [type, prefix]));

  const forgetKinds = new Map(
    features.flatMap((feature) =>
      Object.entries(feature.subjects).map(
        ([local, declaration]) => [`${feature.name}.${local}`, declaration.forget] as const,
      ),
    ),
  );

  return { kind: 'collected', operations, shortIDPrefixes, forgetKinds };
}

export const RESERVED_NAMES: ReadonlySet<string> = new Set([
  'events',
  'kernel',
  'sqlite',
  'storage',
  'system',
]);

function findNameIssue(feature: Feature, names: ReadonlySet<string>): string | null {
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

const PREFIX = /^[a-z]{3}$/u;

function findSubjectIssue(feature: Feature, prefixes: Map<string, string>): string | null {
  for (const [local, declaration] of Object.entries(feature.subjects)) {
    const type = `${feature.name}.${local}`;

    if (!WORD_NAME.test(local)) {
      return `name the subject ${type} as ${feature.name}.<subject>, in lowercase words joined by hyphens`;
    }

    if (!PREFIX.test(declaration.shortIDPrefix)) {
      return `give the subject ${type} a short ID prefix of three lowercase letters, such as msg`;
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

function findProjectionIssue(feature: Feature): string | null {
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

function findWorkerIssue(feature: Feature): string | null {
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

    const waits = pickWaits(worker);

    if (waits.some((waitMs) => !Number.isSafeInteger(waitMs) || waitMs <= 0)) {
      return `set backOffMs of the worker ${feature.name}/${worker.name} to whole numbers of milliseconds above zero`;
    }

    if (waits.length === 2 && (waits[0] ?? 0) > (waits[1] ?? 0)) {
      return `set the longest backOffMs of the worker ${feature.name}/${worker.name} to at least its first`;
    }

    // The rules know the worker's requests by this name, and an operation's actions by theirs.
    if (worker.reaches !== undefined && `${feature.name}.${worker.name}` in feature.operations) {
      return `${feature.name}.${worker.name} names a worker that goes outside and an operation; rename one of them`;
    }

    const unknown = pickUnknownKind(feature, worker.wakesOn?.kinds ?? []);

    if (unknown !== undefined) {
      return `the worker ${feature.name}/${worker.name} wakes on ${unknown}, which no projection of ${feature.name} lists; name only ${feature.name}'s own event kinds in wakesOn`;
    }
  }

  return null;
}

function pickWaits(worker: Worker<AnyScope>): readonly number[] {
  const backOffMs = worker.backOffMs;

  if (backOffMs === undefined) {
    return [];
  }

  return typeof backOffMs === 'number' ? [backOffMs] : [backOffMs.first, backOffMs.longest];
}

function pickUnknownKind(feature: Feature, kinds: readonly string[]): string | undefined {
  const installed = new Set(
    [...feature.projections, ...feature.inMemory].flatMap((projection) => projection.kinds),
  );

  return kinds.find((kind) => !installed.has(kind) || !hasFeaturePrefix(kind, feature.name));
}

function findOperationIssue(
  feature: Feature,
  operations: Map<string, InstalledOperation>,
): string | null {
  for (const [name, operation] of Object.entries(feature.operations)) {
    if (!hasFeaturePrefix(name, feature.name)) {
      return `name the operation ${name} as ${feature.name}.<action>, in lowercase words joined by hyphens`;
    }

    if (!isOperation(operation)) {
      return `give the operation ${name} a description, input and output schemas, and impact, describe and apply functions`;
    }

    if (hasSecretFields(operation) && operation.send !== undefined) {
      return `${name} keeps secret fields and declares a send; a send's later checks need its input and result whole, so move the secret to the send's own feature store`;
    }

    const declaredIssue = findDeclaredIssue(feature.name, name, operation);

    if (declaredIssue !== null) {
      return declaredIssue;
    }

    operations.set(name, {
      name,
      feature: feature.name,
      about: feature.about,
      operation,
      effects: operation.effects ?? [name],
      outside: null,
      kernelImpact: null,
      storesResult: true,
      broughtBy: null,
    });
  }

  return null;
}
