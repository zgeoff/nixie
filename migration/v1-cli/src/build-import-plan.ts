import {
  buildIdleNixie,
  buildNixieSetUp,
  collectNixieOperationEffects,
  openNixieInstallation,
  openNixieKeyRing,
} from '@heynixie/nixie';
import type { NixieActors, NixieHostDeps } from '@heynixie/nixie';
import { openSqliteStore } from '@heynixie/store-sqlite';
import { v1Code } from '@heynixie/v1-code';
import { v1Conversation } from '@heynixie/v1-conversation';
import { v1Definitions } from '@heynixie/v1-definitions';
import { createKernelTarget } from '@heynixie/v1-import';
import type { ImportPlan, ImportTarget } from '@heynixie/v1-import';
import { v1Loop } from '@heynixie/v1-loop';
import { v1Memory } from '@heynixie/v1-memory';
import { v1Models } from '@heynixie/v1-models';
import { v1Notebook } from '@heynixie/v1-notebook';
import { v1Reminders } from '@heynixie/v1-reminders';
import { V1_TOOL_EFFECTS, V1_TOOL_NAMES, v1Rules } from '@heynixie/v1-rules';
import { v1Tasks } from '@heynixie/v1-tasks';
import type { V1TasksOptions } from '@heynixie/v1-tasks';
import { buildStarterRulesImporter } from './build-starter-rules-importer.ts';
import { collectOperationArguments } from './collect-operation-arguments.ts';
import { collectToolRenames } from './collect-tool-renames.ts';

type CarriedJob = Parameters<V1TasksOptions['carryJob']>[0];

interface PlanState {
  zone: string;

  // The installation's actors, once the import opened it.
  actors: NixieActors | null;

  // The job the tasks conversion schedules next, which the conversion build's tasks feature reads.
  carriedJob: CarriedJob;

  // The v2 job of each converted v1 task schedule, by v1 definition ID, for the rules importer.
  jobIDs: ReadonlyMap<string, string>;
}

// The standard distribution's import: its kernel target, the starter rules first in the conversion
// window, then the importer of each v1 area whose feature the distribution wires. The tasks
// conversion runs before the rules conversion, so a v1 rule on a task schedule names its job.
export type ImportPlanDeps = Pick<NixieHostDeps, 'clock' | 'ids'>;

export function buildImportPlan(deps: ImportPlanDeps): ImportPlan {
  const state: PlanState = { zone: 'UTC', actors: null, carriedJob: null, jobIDs: new Map() };
  const readActors = () => state.actors;

  const target = createKernelTarget({
    openKeyRing: (rootKeyPath) => {
      const opened = openNixieKeyRing(rootKeyPath);

      return opened.kind === 'opened' ? opened : { kind: 'refused', detail: opened.detail };
    },
    openStore: openTargetStore,
    close: () => Promise.resolve([]),
    open: async (store, keyRing, importedActors) => {
      const installation = await openNixieInstallation(
        store,
        keyRing,
        { mode: 'stage', importedActors },
        deps,
      );

      if (installation.kind === 'refused') {
        return installation;
      }

      const nixie = buildNixieSetUp(
        installation,
        { zone: state.zone },
        { clock: deps.clock, ids: deps.ids, readCarriedJob: () => state.carriedJob },
      );

      state.actors = nixie.actors;

      return { kind: 'opened', installation, setUp: nixie.setUp };
    },
  });

  return {
    target,
    buildImporters: (settings) => {
      state.zone = settings.ownerZone ?? 'UTC';

      const nixie = buildIdleNixie();

      return [
        buildStarterRulesImporter(readActors),
        v1Conversation(),
        v1Loop(),
        v1Memory(),
        v1Notebook(),
        v1Reminders(),
        v1Models({ v1ConfigFile: settings.v1ConfigFile }),
        v1Tasks({
          taskTools: nixie.taskToolNames,
          ownerZone: settings.ownerZone,
          toolRenames: collectToolRenames(V1_TOOL_NAMES, nixie.taskTools),
          onJobs: (jobIDs) => {
            state.jobIDs = jobIDs;
          },
          carryJob: (job) => {
            state.carriedJob = job;
          },
          readNowMs: deps.clock.now,
          v1ConfigFile: settings.v1ConfigFile,
        }),
        v1Rules({
          v1ToolEffects: V1_TOOL_EFFECTS,
          arguments: collectOperationArguments(nixie.features),
          effects: collectNixieOperationEffects(),
          readJobIDs: () => state.jobIDs,
        }),
        v1Definitions({ definitionsDir: settings.definitionsDir }),
        v1Code(),
      ];
    },
  };
}

type OpenedTargetStore = Awaited<ReturnType<ImportTarget['openStore']>>;

// Opens the import's new data file as the store nixie start opens, and throws a commit hook's
// error, so the import refuses rather than activate past a failed hook.
async function openTargetStore(path: string): Promise<OpenedTargetStore> {
  const opened = await openSqliteStore(path, {
    onCommitHookError: (error) => {
      throw error;
    },
  });

  return opened.kind === 'opened' ? opened : { kind: 'refused', detail: opened.kind };
}
