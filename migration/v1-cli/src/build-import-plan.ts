import { createStoreStorage } from '@heynixie/files';
import { RESERVED_NAMES } from '@heynixie/kernel';
import { NIXIE_ROLES, buildListedNixie, buildNixie } from '@heynixie/nixie';
import type { Actors, Nixie, NixieHostDeps } from '@heynixie/nixie';
import type { Store } from '@heynixie/storage';
import { openRootKeyRing, openSqliteStore } from '@heynixie/store-sqlite';
import { v1Calls } from '@heynixie/v1-calls';
import { v1Code } from '@heynixie/v1-code';
import { v1Coding } from '@heynixie/v1-coding';
import { v1Conversation } from '@heynixie/v1-conversation';
import { v1Definitions } from '@heynixie/v1-definitions';
import { v1Devices } from '@heynixie/v1-devices';
import { V1_GOOGLE_TOOL_NAMES, v1Google } from '@heynixie/v1-google';
import { v1Images } from '@heynixie/v1-images';
import { createKernelTarget } from '@heynixie/v1-import';
import type { ImportPlan, ImportTarget } from '@heynixie/v1-import';
import { v1Loop } from '@heynixie/v1-loop';
import { v1Mail } from '@heynixie/v1-mail';
import { v1MCP } from '@heynixie/v1-mcp';
import { v1Memory } from '@heynixie/v1-memory';
import { v1Models } from '@heynixie/v1-models';
import { v1Moments } from '@heynixie/v1-moments';
import { v1Notebook } from '@heynixie/v1-notebook';
import { v1Places } from '@heynixie/v1-places';
import { v1Reminders } from '@heynixie/v1-reminders';
import { V1_TOOL_EFFECTS, V1_TOOL_NAMES, isV1ShippedNote, v1Rules } from '@heynixie/v1-rules';
import { v1Screens } from '@heynixie/v1-screens';
import { v1Spending } from '@heynixie/v1-spending';
import { v1Tasks } from '@heynixie/v1-tasks';
import type { V1TasksOptions } from '@heynixie/v1-tasks';
import { v1Texts } from '@heynixie/v1-texts';
import { v1Vault } from '@heynixie/v1-vault';
import { v1Wallet } from '@heynixie/v1-wallet';
import invariant from 'tiny-invariant';
import { buildStarterRulesImporter } from './build-starter-rules-importer.ts';
import { collectInstalledEffects } from './collect-installed-effects.ts';
import { collectOperationArguments } from './collect-operation-arguments.ts';
import { collectToolRenames } from './collect-tool-renames.ts';

type CarriedTask = Parameters<V1TasksOptions['carryTask']>[0];

interface PlanState {
  homeZone: string;

  // the new store, which holds the imported files too
  store: Store | null;
  built: { readonly actors: Actors; readonly nixie: Nixie } | null;

  // What the task or the repeating reminder that the conversion sets next carries over, which the
  // conversion build reads.
  carriedTask: CarriedTask;

  // The v2 task of each converted v1 task schedule, by v1 definition ID, for the rules importer.
  taskIDs: ReadonlyMap<string, string>;

  // The accounts that came over and are on, for the tasks importer.
  accountIDs: ReadonlySet<string>;
}

// The standard distribution's import. In the conversion window the starter rules come first. The models and
// the definitions come before the tasks, so a task gets its v1 model and skills, and the tasks before the
// rules, so a v1 rule on a task schedule names its task.
export type ImportPlanDeps = Pick<NixieHostDeps, 'clock' | 'ids'>;

export function buildImportPlan(deps: ImportPlanDeps): ImportPlan {
  const state: PlanState = {
    homeZone: 'UTC',
    store: null,
    built: null,
    carriedTask: null,
    taskIDs: new Map(),
    accountIDs: new Set(),
  };

  const readActors = () => state.built?.actors ?? null;

  const target = createKernelTarget({
    openKeyRing: (rootKeyPath) => {
      const opened = openRootKeyRing(rootKeyPath);

      return opened.kind === 'opened' ? opened : { kind: 'refused', detail: opened.detail };
    },
    openStore: async (path) => {
      const opened = await openTargetStore(path);

      state.store = opened.kind === 'opened' ? opened.store : null;

      return opened;
    },
    clock: deps.clock,
    ids: deps.ids,
    roles: NIXIE_ROLES,
    close: async () => {
      await state.built?.nixie.built.search.close();

      return [];
    },
    build: (actors) => {
      const nixie = buildNixie(actors, {
        homeZone: state.homeZone,
        ...(state.store === null ? {} : { fileStorage: createStoreStorage(state.store) }),
        clock: deps.clock,
        ids: deps.ids,

        // The import reports each step itself, and no worker runs in it.
        log: () => {},
        readCarriedTask: () => state.carriedTask,
        isImportedNote: isV1ShippedNote,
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
      const effects = collectInstalledEffects(listed.plan);

      const usedNames = new Set([
        ...listed.plan.features.map((feature) => feature.name),
        ...[...effects.keys()].map((operation) => operation.split('.', 1).join('')),
      ]);

      const taskTools = listed.built.assistant.listTaskTools();

      return [
        buildStarterRulesImporter(readActors),
        v1Conversation(),
        v1Loop(),
        v1Devices(),
        v1Vault(),
        v1Wallet(),
        v1Memory(),
        v1Moments(),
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
        v1Google({
          onAccounts: (accountIDs) => {
            state.accountIDs = accountIDs;
          },
        }),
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
          onTasks: (taskIDs) => {
            state.taskIDs = taskIDs;
          },
          carryTask: (task) => {
            state.carriedTask = task;
          },
          readAccountIDs: () => state.accountIDs,
          readNowMs: deps.clock.now,
          v1ConfigFile: settings.v1ConfigFile,
        }),
        v1Coding(),
        v1Rules({
          v1ToolEffects: V1_TOOL_EFFECTS,
          arguments: collectOperationArguments(listed.plan.features),
          effects,
          readTaskIDs: () => state.taskIDs,
          readHostID: () => {
            const actors = readActors();

            invariant(actors !== null, 'the conversion window bound the actors');

            return actors.host.id;
          },
        }),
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
