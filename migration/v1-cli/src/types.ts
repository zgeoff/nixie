import type { Clock, Feature, HostPlan, IDSource, Import } from '@heynixie/kernel';
import type { Actors, NixieParts, NixieRole } from '@heynixie/nixie';
import type { ImportSettings } from '@heynixie/v1-import';
import type { FeatureImporter } from '@heynixie/v1-import/extension';

type ReadCarriedTask = NonNullable<NixieParts['readCarriedTask']>;

export interface TaskTool {
  readonly name: string;
  readonly operation: string;
}

// The ID and the last time of the task that the import makes next, or null between two tasks.
export type CarriedTask = ReturnType<ReadCarriedTask>;

// Builds a distribution as its start and its install do. The import builds it once to read what it
// holds, and once for the new installation.
export type BuildForImport = (
  actors: Actors,

  // Hand readCarriedTask to the tasks and the reminders, or the import refuses.
  parts: NixieParts & { readonly readCarriedTask: ReadCarriedTask },
) => {
  readonly plan: HostPlan<readonly Feature[]>;
  readonly imports: readonly Import<NixieRole>[];

  // Every tool that a task may hold.
  readonly taskTools: readonly TaskTool[];

  // Closes what the build opened beside the store, such as a search index.
  readonly close: () => Promise<void>;
};

// What the importers read of the import and of the distribution that it writes for.
export interface V1ImporterContext {
  readonly settings: ImportSettings;
  readonly clock: Clock;
  readonly taskTools: readonly TaskTool[];

  // Whether a feature or an operation of the distribution, or nixie itself, has the name.
  readonly isUsedName: (name: string) => boolean;

  // Tasks can use only accounts that came over and are on.
  readonly onAccounts: (accountIDs: ReadonlySet<string>) => void;
  readonly readAccountIDs: () => ReadonlySet<string>;

  // Called with what the task or the reminder that the conversion sets next carries over, and with
  // null after it.
  readonly carryTask: (task: CarriedTask) => void;
}

// The rows that can't stay behind unsaid: an SQL condition on the rows of each table.
export type HeldRows = Readonly<Record<string, string>>;

// One area of v1: the importer that accounts for its tables, and the features it writes through.
export interface V1Importer {
  // The features and services by name. A distribution without one of them leaves the area out. Empty
  // for an importer that writes through none.
  readonly features: readonly string[];

  // Every row of the tables that the importer claims is held. This adds a table, or narrows one.
  readonly held?: HeldRows;
  readonly build: (context: V1ImporterContext) => FeatureImporter;
}

export interface ImportPlanParts {
  readonly build: BuildForImport;

  // Every area's importer, in the order they run.
  readonly importers: readonly V1Importer[];
  readonly clock: Clock;
  readonly ids: IDSource;
}
