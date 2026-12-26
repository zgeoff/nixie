import { createFolderStorage } from '@heynixie/files';
import { RESERVED_NAMES, listOperations } from '@heynixie/kernel';
import { LISTED_ACTORS, NIXIE_ROLES } from '@heynixie/nixie';
import type { NixieParts } from '@heynixie/nixie';
import {
  openNodeFolder,
  openRootKeyRing,
  openSqliteStore,
  readFoldersIssue,
} from '@heynixie/store-sqlite';
import { createKernelTarget } from '@heynixie/v1-import';
import type { ImportOptions, ImportPlan, ImportSettings, ImportTarget } from '@heynixie/v1-import';
import type { FeatureImporter } from '@heynixie/v1-import/extension';
import invariant from 'tiny-invariant';
import { buildLeftOutImporter } from './build-left-out-importer.ts';
import type {
  BuildForImport,
  CarriedTask,
  ImportPlanParts,
  V1Importer,
  V1ImporterContext,
} from './types.ts';

interface PlanState {
  built: ReturnType<BuildForImport> | null;

  // What the conversion sets next carries over, which the distribution's build reads.
  carriedTask: CarriedTask;
}

// The import into one distribution: the target that builds it for the new installation, and an
// importer for each area of v1, with a stand-in for an area that the distribution leaves out.
export async function createImportPlan(
  settings: ImportSettings,
  parts: ImportPlanParts,
): Promise<ImportPlan> {
  const state: PlanState = { built: null, carriedTask: null };

  const nixieParts: NixieParts = {
    homeZone: settings.ownerZone ?? 'UTC',
    clock: parts.clock,
    ids: parts.ids,

    // The import reports each step itself, and no worker runs in it.
    log: () => {},
  };

  const readCarriedTask = () => state.carriedTask;

  const target = createKernelTarget({
    openKeyRing: (rootKeyPath) => {
      const opened = openRootKeyRing(rootKeyPath);

      return opened.kind === 'opened' ? opened : { kind: 'refused', detail: opened.detail };
    },
    openStore: openTargetStore,
    openFiles: openTargetFiles,
    clock: parts.clock,
    ids: parts.ids,
    roles: NIXIE_ROLES,
    close: async () => {
      await state.built?.close();

      return [];
    },
    build: (actors, files) => {
      state.built = parts.build(actors, { ...nixieParts, fileStorage: files, readCarriedTask });

      return state.built;
    },
  });

  const listed = parts.build(LISTED_ACTORS, { ...nixieParts, readCarriedTask });

  const features = new Set(listed.plan.features.map((feature) => feature.name));

  const operations = listOperations(listed.plan.features, listed.plan.services);

  const usedNames = new Set([
    ...features,
    ...operations.map((listing) => listing.operation.split('.', 1).join('')),
  ]);

  const context: V1ImporterContext = {
    settings,
    clock: parts.clock,
    taskTools: listed.taskTools,
    isUsedName: (name) => RESERVED_NAMES.has(name) || usedNames.has(name),
    carryTask: (task) => {
      state.carriedTask = task;
    },
  };

  await listed.close();

  return {
    target,
    importers: parts.importers.map((importer) => buildImporter(importer, context, features)),
  };
}

type OpenedTargetStore = Awaited<ReturnType<ImportTarget['openStore']>>;

// Opens the import's new data file as the store nixie start opens, and throws a commit hook's
// error, so the import refuses rather than activate past a failed hook.
async function openTargetStore(path: string): Promise<OpenedTargetStore> {
  const opened = await openSqliteStore(path, {
    log: (event: string) => {
      invariant(event !== 'store.commit_hook_failed', 'a commit hook failed');
    },
  });

  return opened.kind === 'opened' ? opened : { kind: 'refused', detail: opened.kind };
}

type OpenedFiles = ReturnType<ImportTarget['openFiles']>;

// Opens the files folder as nixie start opens it, and refuses one that nixie start would refuse.
function openTargetFiles(options: ImportOptions): OpenedFiles {
  const issue = readFoldersIssue({
    filesDir: options.filesDir,
    backupDir: null,
    dataPath: options.targetPath,
    rootKeyPath: options.targetKeyFile,
    requestCopiesDir: null,
    sources: [],
  });

  return issue === null
    ? { kind: 'opened', storage: createFolderStorage(openNodeFolder(options.filesDir)) }
    : { kind: 'refused', detail: issue.detail };
}

function buildImporter(
  importer: V1Importer,
  context: V1ImporterContext,
  features: ReadonlySet<string>,
): FeatureImporter {
  const built = importer.build(context);
  const missing = importer.features.filter((feature) => !features.has(feature));

  return missing.length === 0
    ? built
    : buildLeftOutImporter(built, { missing, heldIn: importer.heldIn ?? built.tables });
}
