import { createFolderStorage } from '@heynixie/files';
import { RESERVED_NAMES, listOperations } from '@heynixie/kernel';
import { NIXIE_ROLES, buildListedNixie, buildNixie } from '@heynixie/nixie';
import type { Actors, Nixie, NixieHostDeps } from '@heynixie/nixie';
import {
  openNodeFolder,
  openRootKeyRing,
  openSqliteStore,
  readFoldersIssue,
} from '@heynixie/store-sqlite';
import { v1Calls } from '@heynixie/v1-calls';
import { v1Code } from '@heynixie/v1-code';
import { v1Coding } from '@heynixie/v1-coding';
import { v1Conversation } from '@heynixie/v1-conversation';
import { v1Definitions } from '@heynixie/v1-definitions';
import { v1Devices } from '@heynixie/v1-devices';
import { V1_GOOGLE_TOOL_NAMES, v1Google } from '@heynixie/v1-google';
import { v1Images } from '@heynixie/v1-images';
import { createKernelTarget } from '@heynixie/v1-import';
import type { ImportOptions, ImportPlan, ImportTarget } from '@heynixie/v1-import';
import { v1Loop } from '@heynixie/v1-loop';
import { v1Mail } from '@heynixie/v1-mail';
import { v1MCP } from '@heynixie/v1-mcp';
import { v1Memory } from '@heynixie/v1-memory';
import { v1Models } from '@heynixie/v1-models';
import { v1Notebook } from '@heynixie/v1-notebook';
import { v1Places } from '@heynixie/v1-places';
import { v1Reminders } from '@heynixie/v1-reminders';
import { v1Rules } from '@heynixie/v1-rules';
import { v1Screens } from '@heynixie/v1-screens';
import { v1Spending } from '@heynixie/v1-spending';
import { V1_TOOL_NAMES, v1Tasks } from '@heynixie/v1-tasks';
import type { V1TasksOptions } from '@heynixie/v1-tasks';
import { v1Texts } from '@heynixie/v1-texts';
import { v1Vault } from '@heynixie/v1-vault';
import invariant from 'tiny-invariant';
import { buildStarterRulesImporter } from './build-starter-rules-importer.ts';
import { collectToolRenames } from './collect-tool-renames.ts';

type CarriedTask = Parameters<V1TasksOptions['carryTask']>[0];

interface PlanState {
  homeZone: string;
  built: { readonly actors: Actors; readonly nixie: Nixie } | null;

  // What the task or the repeating reminder that the conversion sets next carries over, which the
  // conversion build reads.
  carriedTask: CarriedTask;
}

// The standard distribution's import. In the conversion window the starter rules come first. The
// models and the definitions come before the tasks, so a task gets its v1 model and skills.
export type ImportPlanDeps = Pick<NixieHostDeps, 'clock' | 'ids'>;

export function buildImportPlan(deps: ImportPlanDeps): ImportPlan {
  const state: PlanState = { homeZone: 'UTC', built: null, carriedTask: null };
  const readActors = () => state.built?.actors ?? null;

  const target = createKernelTarget({
    openKeyRing: (rootKeyPath) => {
      const opened = openRootKeyRing(rootKeyPath);

      return opened.kind === 'opened' ? opened : { kind: 'refused', detail: opened.detail };
    },
    openStore: openTargetStore,
    openFiles: openTargetFiles,
    clock: deps.clock,
    ids: deps.ids,
    roles: NIXIE_ROLES,
    close: async () => {
      await state.built?.nixie.built.search.close();

      return [];
    },
    build: (actors, files) => {
      const nixie = buildNixie(actors, {
        homeZone: state.homeZone,
        fileStorage: files,
        clock: deps.clock,
        ids: deps.ids,

        // The import reports each step itself, and no worker runs in it.
        log: () => {},
        readCarriedTask: () => state.carriedTask,
      });

      state.built = { actors, nixie };

      return nixie.plan;
    },
  });

  return {
    target,
    buildImporters: (settings) => {
      state.homeZone = settings.ownerZone ?? 'UTC';

      const listed = buildListedNixie();
      const operations = listOperations(listed.plan.features, listed.plan.services);

      const usedNames = new Set([
        ...listed.plan.features.map((feature) => feature.name),
        ...operations.map((listing) => listing.operation.split('.', 1).join('')),
      ]);

      const taskTools = listed.built.assistant.listTaskTools();

      return [
        buildStarterRulesImporter(readActors),
        v1Conversation(),
        v1Loop(),
        v1Devices(),
        v1Vault(),
        v1Memory(),
        v1Notebook(),
        v1Reminders({
          ownerZone: settings.ownerZone,
          readNowMs: deps.clock.now,
          carryAfterMs: (afterMs) => {
            state.carriedTask = afterMs === null ? null : { afterMs, taskID: null };
          },
        }),
        v1Places(),
        v1Mail(),
        v1Texts(),
        v1Google(),
        v1Models({ v1ConfigFile: settings.v1ConfigFile }),
        v1Definitions({ definitionsDir: settings.definitionsDir }),
        v1Spending(),
        v1Calls({
          v1ConfigFile: settings.v1ConfigFile,
          definitionsDir: settings.definitionsDir,
        }),
        v1Tasks({
          taskTools,
          ownerZone: settings.ownerZone,
          toolRenames: collectToolRenames({ ...V1_TOOL_NAMES, ...V1_GOOGLE_TOOL_NAMES }, taskTools),
          carryTask: (task) => {
            state.carriedTask = task;
          },
          readNowMs: deps.clock.now,
          v1ConfigFile: settings.v1ConfigFile,
        }),
        v1Coding(),
        v1Rules(),
        v1MCP({
          v1ConfigFile: settings.v1ConfigFile,
          isUsedName: (name) => RESERVED_NAMES.has(name) || usedNames.has(name),
        }),
        v1Code(),

        // after the code runs, whose files some images came from
        v1Images(),
        v1Screens({ sourceDir: settings.sourceDir }),
      ];
    },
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
