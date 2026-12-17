import { ERASED_KIND } from '@heynixie/events';
import type { AnyFeature, Parsed, PrepareScope, WriteTx } from '../types.ts';

// How core calls an operation it checked: with the input the same operation's parse returned.
interface UntypedOperation {
  readonly parse: (input: unknown) => Parsed<unknown>;
  readonly prepare?: (input: unknown, signal: AbortSignal, scope: PrepareScope) => Promise<unknown>;
  readonly run: (tx: WriteTx, input: unknown, prepared: unknown) => unknown;
}

export interface OwnedOperation {
  readonly feature: string;
  readonly operation: UntypedOperation;
}

export type OperationTable = ReadonlyMap<string, OwnedOperation>;

export type CollectedOperations =
  | { readonly kind: 'collected'; readonly operations: OperationTable }
  | { readonly kind: 'refused'; readonly issue: string };

// Checks every feature and the policy before anything migrates, so a wiring mistake fails start with
// nothing changed.
export function collectOperations(
  features: readonly AnyFeature[],
  policyNames: readonly string[],
): CollectedOperations {
  const names = new Set<string>();
  const operations = new Map<string, OwnedOperation>();

  for (const feature of features) {
    const issue = findFeatureIssue(feature, names);

    if (issue !== null) {
      return { kind: 'refused', issue };
    }

    names.add(feature.name);

    const kindIssue = findKindIssue(feature);

    if (kindIssue !== null) {
      return { kind: 'refused', issue: kindIssue };
    }

    const entries: [string, unknown][] = Object.entries(feature.operations ?? {});

    for (const [name, operation] of entries) {
      if (!hasFeaturePrefix(name, feature.name)) {
        return {
          kind: 'refused',
          issue: `name the operation ${name} as ${feature.name}.<action>, in lowercase words joined by hyphens`,
        };
      }

      if (!isOperation(operation)) {
        return {
          kind: 'refused',
          issue: `give the operation ${name} a parse and a run function, and a prepare only as a function`,
        };
      }

      operations.set(name, { feature: feature.name, operation });
    }
  }

  const stray = policyNames.find((name) => !operations.has(name));

  if (stray !== undefined) {
    return {
      kind: 'refused',
      issue: `the policy has a rule for ${stray}, which no feature declares`,
    };
  }

  return { kind: 'collected', operations };
}

const FEATURE_NAME = /^[a-z][a-z0-9]*$/u;

const RESERVED_NAMES: ReadonlySet<string> = new Set([
  'core',
  'events',
  'storage',
  'sqlite',
  'system',
]);

function findFeatureIssue(feature: AnyFeature, names: ReadonlySet<string>): string | null {
  if (typeof feature.name !== 'string' || !FEATURE_NAME.test(feature.name)) {
    return `name the feature ${JSON.stringify(feature.name)} in lowercase letters and digits, starting with a letter`;
  }

  if (RESERVED_NAMES.has(feature.name)) {
    return `the feature name ${feature.name} is reserved`;
  }

  if (names.has(feature.name)) {
    return `two features are named ${feature.name}`;
  }

  if (feature.schema !== undefined && feature.schema.owner !== feature.name) {
    return `set the schema owner of ${feature.name} to ${feature.name}, not ${feature.schema.owner}`;
  }

  return findProjectionIssue(feature) ?? findWorkerIssue(feature);
}

function findProjectionIssue(feature: AnyFeature): string | null {
  const projectionNames = new Set<string>();

  for (const projection of feature.projections ?? []) {
    if (projection.owner !== feature.name) {
      return `set the owner of the projection ${projection.name} to ${feature.name}, not ${projection.owner}`;
    }

    if (projectionNames.has(projection.name)) {
      return `${feature.name} has two projections named ${projection.name}`;
    }

    projectionNames.add(projection.name);
  }

  return null;
}

const WORD_NAME = /^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/u;

function findWorkerIssue(feature: AnyFeature): string | null {
  const workerNames = new Set<string>();

  for (const worker of feature.workers ?? []) {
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
  }

  return null;
}

// The prefix keeps two features from sharing a kind. Kinds already in the log are not checked, so
// imported history of a feature left out never refuses a start. Any feature may read the log's
// record of each erasure, to drop what it derived from erased content.
function findKindIssue(feature: AnyFeature): string | null {
  for (const projection of feature.projections ?? []) {
    const stray = projection.kinds.find(
      (kind) => kind !== ERASED_KIND && !hasFeaturePrefix(kind, feature.name),
    );

    if (stray !== undefined) {
      return `name the event kind ${stray} of ${feature.name} as ${feature.name}.<event>, in lowercase words joined by hyphens`;
    }
  }

  return null;
}

function hasFeaturePrefix(name: string, featureName: string): boolean {
  const prefix = `${featureName}.`;

  return name.startsWith(prefix) && WORD_NAME.test(name.slice(prefix.length));
}

function isOperation(value: unknown): value is UntypedOperation {
  return (
    typeof value === 'object' &&
    value !== null &&
    'parse' in value &&
    typeof value.parse === 'function' &&
    'run' in value &&
    typeof value.run === 'function' &&
    (!('prepare' in value) || value.prepare === undefined || typeof value.prepare === 'function')
  );
}
