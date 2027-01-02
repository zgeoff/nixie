import { agent } from '@heynixie/agent';
import type { AgentSurface } from '@heynixie/agent';
import { defineFeature } from '@heynixie/kernel';
import type { ReadTx, WriteTx } from '@heynixie/kernel';
import { sandboxes } from '@heynixie/sandboxes';
import type { ScriptProcess } from '@heynixie/script-replay';
import { threads } from '@heynixie/threads';
import type { Step } from '@heynixie/threads';
import { OUTCOME_SUBJECT_TYPE, SCRIPT_SUBJECT_TYPE, SURFACE_OPERATIONS } from './constants.ts';
import { openExecute } from './execute/open-execute.ts';
import { makeFunctionPicker } from './functions/make-function-picker.ts';
import { buildReadResult } from './operations/build-read-result.ts';
import { buildRunScript } from './operations/build-run-script.ts';
import { buildStopScript } from './operations/build-stop-script.ts';
import { startMessage } from './operations/start-message.ts';
import { endedMessage } from './outcome/ended-message.ts';
import { readOutcome } from './outcome/read-outcome.ts';
import { settledMessage } from './outcome/settled-message.ts';
import { writeScriptEnd } from './outcome/write-script-end.ts';
import type { Ending } from './outcome/write-script-end.ts';
import { dropStartAction } from './schema/drop-start-action.ts';
import { SCRIPTS_MIGRATIONS } from './schema/scripts-migrations.ts';
import { readScript } from './state/read-script.ts';
import type { StoredScript } from './state/read-script.ts';
import { SCRIPTS_PROJECTION } from './state/scripts-projection.ts';
import { buildInterrupted } from './steps/build-interrupted.ts';
import { readOutsideEnd } from './steps/read-outside-end.ts';
import { runScriptStep } from './steps/run-script-step.ts';
import type { StepParts } from './steps/run-script-step.ts';
import type { CreateExecuteSurfaceOptions, ScriptsScope, ScriptsTables } from './types.ts';
import { createScriptWatch } from './watch/create-script-watch.ts';

// How many scripts step at once, which is how many replays the sandbox runs side by side.
const SLOTS = 4;

// An interrupted turn stops its script within this time.
const STOP_LOOK_MS = 1000;
const ENDINGS_LOOK_MS = 60 * 60 * 1000;

// Scripts that a model writes against nixie's operations. Each is a thread of its own, which acts
// through the same path as a tool does, under the permissions of the thread that started it. The
// distribution installs the feature, and lists the surface that gives the model execute.
export function createExecuteSurface(options: CreateExecuteSurfaceOptions) {
  const watch = createScriptWatch();
  const engine = options.process === null ? null : createEngineUse(options.process);

  const pickOffered = makeFunctionPicker({
    // Never one that another surface keeps to itself.
    listHiddenOperations: () => [...options.listHiddenOperations(), ...bound.listHidden()],
    wordListings: (listings) => bound.wordListings(listings),
  });

  const surface: AgentSurface = {
    operations: SURFACE_OPERATIONS,
    open: (host) =>
      openExecute({
        host,
        pickOffered,
        abilities: options.abilities ?? {},
        example: options.example ?? null,
        watch,
        readFunctions: options.process?.readFunctions ?? null,
        readOutcome: (wired, scriptID) => readForTurn(wired, scriptID),
        clock: options.clock,
      }),
  };

  const bound = agent.surfaces.use<ScriptsScope>(surface);

  const kit = defineFeature<ScriptsTables>()({
    name: 'scripts',
    subjects: {
      script: { shortIDPrefix: 'scr', forget: 'plain' },
      outcome: { shortIDPrefix: 'sco', forget: 'plain' },
    },
    migrations: SCRIPTS_MIGRATIONS,
    eventMigrations: [dropStartAction],
    uses: {
      surface: bound,
      work: threads.runners.use<ScriptsScope>({
        slots: SLOTS,
        followsStarter: true,
        runStep: (step: Step<ScriptsScope>) => runScriptStep(stepParts, step),
      }),
      messages: threads.messages.use({
        start: startMessage,
        ended: endedMessage,
        settled: settledMessage,
      }),
      ...(engine === null ? {} : { engine }),
    },
  });

  const ports = {
    canRun: options.process !== null,
    work: kit.uses.work,
    messages: kit.uses.messages,
    watch,
  };

  const stepParts: StepParts = {
    ...ports,
    engine:
      engine === null || options.process === null
        ? null
        : { process: options.process, sandboxes: engine, given: new Set() },
    words: options.words,
    ownerName: options.ownerName,
    readZone: options.readZone,
    clock: options.clock,
    pickOffered,
    triggers: options.triggers ?? null,
    log: options.log,
    retries: new Map(),
    silences: new Map(),
  };

  // Ends one that may have ended since it was listed.
  const writeEnded = async (
    tx: WriteTx<ScriptsScope>,
    scriptID: string,
    readEnd: (script: StoredScript) => Promise<Omit<Ending, 'script'> | null>,
  ): Promise<void> => {
    const script = await readScript(tx, scriptID);

    const ending = script === null || script.row.state !== 'open' ? null : await readEnd(script);

    if (script !== null && ending !== null) {
      await writeScriptEnd(tx, ports, { script, ...ending });
    }
  };

  const readForTurn = kit.readPort(async (tx, scriptID: string) => {
    const script = await readScript(tx, scriptID);

    if (script === null) {
      throw new Error(`no script has the ID ${scriptID}`);
    }

    const row = script.row;

    const outcome = await readOutcome(tx, script, watch.getPhase(scriptID));

    const shownItems =
      outcome.state === 'returned' && outcome.result !== undefined
        ? script.heard.flatMap((call) =>
            call.kind === 'done' && call.answer.ok
              ? (options.listShownItems?.(call.operation, call.answer.value, outcome.result) ?? [])
              : [],
          )
        : [];

    return {
      outcome,
      ...(shownItems.length === 0 ? {} : { shownItems: [...new Set(shownItems)] }),
      sources: row.outcome_id === null ? [] : [{ type: OUTCOME_SUBJECT_TYPE, id: row.outcome_id }],
      isMessage: row.state !== 'open' && row.is_told === 0,
    };
  });

  const feature = kit.feature({
    operations: {
      'scripts.run': kit.operation(buildRunScript(ports)),
      'scripts.result': kit.operation(buildReadResult(ports)),
      'scripts.stop': kit.operation(buildStopScript(ports)),
    },
    projections: [kit.projection(SCRIPTS_PROJECTION)],
    workers: [
      kit.worker({
        name: 'stops',
        everyMs: STOP_LOOK_MS,
        runsWhileHeld: true,
        work: async (context) => {
          for (const scriptID of watch.listStops()) {
            // The turn already told its thread, and a message would start another.
            await context.write((tx) =>
              writeEnded(tx, scriptID, (script) =>
                Promise.resolve({
                  end: buildInterrupted(options.ownerName),
                  heardBy: script.row.starter_id,
                }),
              ),
            );

            watch.removeStop(scriptID);
          }
        },
      }),

      // Finish a waiting script if its own record goes or its starter stops.
      kit.worker({
        name: 'endings',
        everyMs: ENDINGS_LOOK_MS,
        wakesOn: { forgets: [SCRIPT_SUBJECT_TYPE], subjectTypes: ['kernel.stop'] },
        runsWhileHeld: true,
        work: async (context) => {
          const openIDs = await context.read((tx) => readOpenIDs(tx));

          for (const scriptID of openIDs) {
            await context.write((tx) =>
              writeEnded(tx, scriptID, (script) => readOutsideEnd(tx, script)),
            );
          }
        },
      }),
    ],
  });

  return { feature, surface };
}

// No network, so answer is the program's only way out, and nothing in it matters.
function createEngineUse(process: ScriptProcess) {
  return sandboxes.persistent({
    name: 'engine',
    image: process.image,
    limits: process.limits,
    answer: (_key, request) => process.answer(request),
    carryOver: null,
  });
}

async function readOpenIDs(tx: ReadTx<ScriptsScope>): Promise<readonly string[]> {
  const rows = await tx.db
    .selectFrom('scripts_scripts')
    .select('script_id')
    .where('state', '=', 'open')
    .execute();

  return rows.map((row) => row.script_id);
}
