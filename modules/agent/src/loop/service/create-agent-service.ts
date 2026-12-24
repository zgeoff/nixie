import type { PartReport, Scope, WiredRead, WiredTx } from '@heynixie/kernel';
import type { Step } from '@heynixie/threads';
import invariant from 'tiny-invariant';
import { AGENT_SERVICE } from '../../constants.ts';
import type { ModelChoice, ThreadMessage } from '../../types.ts';
import { bindShortIDs } from '../../words/bind-short-ids.ts';
import { buildLoopFeature } from '../build-loop-feature.ts';
import { DEFAULT_LOOP_SETTINGS } from '../constants.ts';
import { readRecordsSinceAnswer } from '../state/read-records-since-answer.ts';
import { readThreadRecords } from '../state/read-thread-records.ts';
import { removeGuests } from '../state/remove-guests.ts';
import { removeTranscript } from '../state/remove-transcript.ts';
import type { LoopRecord } from '../state/types.ts';
import { pickCurrentTranscript } from '../turn/pick-current-transcript.ts';
import { pickRetry } from '../turn/pick-retry.ts';
import { collectOpenTurn } from '../turn/pick-step.ts';
import { pickTurnsReport } from '../turn/pick-turns-report.ts';
import { runThreadWork } from '../turn/run-thread-work.ts';
import type { KnownTurn, LoopRuntime, ProcessStart, WorkContext } from '../turn/types.ts';
import { writeInterrupt } from '../turn/write-interrupt.ts';
import type { LoopModel, ModelWait } from '../types.ts';
import { attachKey, isAttachable } from './attach-key.ts';
import type { AgentPorts, RunningThreads } from './attach-key.ts';
import { buildStepThread } from './build-step-thread.ts';
import { createGuestHolder } from './create-guest-holder.ts';
import { createWaitingThreads } from './create-waiting-threads.ts';
import { openChosenProvider } from './open-chosen-provider.ts';
import { runUntilHeard } from './run-until-heard.ts';
import type { AgentOptions, AgentService, ChosenModel, MessageReader } from './types.ts';

const NO_MODEL_WAIT: ModelWait = {
  kind: 'model',
  provider: null,
  text: 'This nixie runs no model.',
};

// What the rules know a model's request by.
const MODEL_WORK = 'models.step';

// The agent as a service: it owns the transcript and agent.thread, and its one worker only wakes turns that wait for a model. A
// feature's runner, which the threads service steps, calls it for each step.
export function createAgentService<Profile>(options: AgentOptions<Profile>): AgentService {
  const active = new Map<string, AbortController>();

  const guest = options.guest ?? null;

  // The interrupt of each feature whose threads a model runs.
  const interrupts: ((wired: WiredTx, threadID: string) => Promise<boolean>)[] = [];

  const loop = buildLoopFeature(
    active,
    async (wired, threadID) => {
      for (const interrupt of interrupts) {
        const isPassed = await interrupt(wired, threadID);

        if (isPassed) {
          return true;
        }
      }

      return false;
    },
    guest,
  );

  const knownTurns = new Map<string, KnownTurn>();

  const waiting = createWaitingThreads();

  const settings = {
    ...DEFAULT_LOOP_SETTINGS,
    silentAfterMs: options.silentAfterMs ?? DEFAULT_LOOP_SETTINGS.silentAfterMs,
  };

  type Reads = Pick<AgentService, 'readOpenTurnID' | 'readRetry' | 'wordForUser'> & {
    readonly readTurnsReport: () => Promise<PartReport>;
  };

  const held: { reads: Reads | null } = { reads: null };
  const listContextOperations = options.listContextOperations ?? (() => []);
  const harness = options.harness;

  return {
    key: AGENT_SERVICE,
    owner: loop.feature,
    healthCheck: {
      part: 'turns',
      weight: 'advice',
      check: () => {
        invariant(held.reads !== null, 'the agent has not started');

        return held.reads.readTurnsReport();
      },
    },
    readOpenTurnID: (threadID) => {
      invariant(held.reads !== null, 'the agent has not started');

      return held.reads.readOpenTurnID(threadID);
    },
    readRetry: (threadID) => {
      invariant(held.reads !== null, 'the agent has not started');

      return held.reads.readRetry(threadID);
    },
    readModelWait: (threadID) => knownTurns.get(threadID)?.waitsFor ?? null,
    wordForUser: (wired, message, threadID) => {
      invariant(held.reads !== null, 'the agent has not started');

      return held.reads.wordForUser(wired, message, threadID);
    },
    access: 'feature-code',
    start: (uses, context) => {
      const words = options.words;

      words[bindShortIDs](context.shortIDs);

      const read = <T>(work: (wired: WiredRead) => Promise<T>) =>
        context.read((tx) => work(tx.wired));

      const surface = options.buildSurface({
        findOperation: context.findOperation,
        shortIDs: context.shortIDs,
        clock: context.clock,
        words,
        newFence: options.newFence,
        read,
      });

      const processStart: ProcessStart = {
        atMs: context.clock.now(),
        version: options.appVersion,
        outage: options.outage,
      };

      const readTranscript = <T>(
        threadID: string,
        pick: (records: readonly LoopRecord[], nowMs: number) => T,
      ): Promise<T> =>
        context.read((tx) =>
          loop.readPort(tx.wired, async (ltx) => {
            const records = await readThreadRecords(ltx, threadID);

            return pick(pickCurrentTranscript(records), ltx.nowMs);
          }),
        );

      held.reads = {
        readOpenTurnID: (threadID) =>
          readTranscript(threadID, (records) => collectOpenTurn(records)?.turnID ?? null),
        readRetry: (threadID) =>
          readTranscript(threadID, (records, nowMs) =>
            pickRetry(records, nowMs, knownTurns.get(threadID) ?? null),
          ),
        readTurnsReport: () =>
          context.read((tx) =>
            loop.readPort(tx.wired, async (ltx) => {
              const records = await readRecordsSinceAnswer(ltx, options.watchedThreadID);

              return pickTurnsReport(records);
            }),
          ),
        wordForUser: async (wired, message, threadID) => {
          const worded = await surface.wordMessage(wired, message, {
            threadID,
            findOperation: context.findOperation,
            isForUser: true,
          });

          return worded.text;
        },
      };

      const runTurns = async <S extends Scope>(step: Step<S>, running: RunningThreads<S>) => {
        const threadID = step.thread.id;
        const feature = running.binding.feature;

        const started = await read(async (wired) => ({
          sources: await options.readContext(wired, feature, threadID),
          zone: await words.readZone(wired),
        }));

        const guests = createGuestHolder(guest);
        const zone = started.zone;
        const reader: MessageReader = { threadID, findOperation: context.findOperation, zone };

        const built = buildStepThread(step, running.options, {
          forStep: surface.forStep,
          hiddenOperations: listContextOperations(),
          wordMessages: (messages) =>
            read(async (wired) => {
              const worded: ThreadMessage[] = [];

              for (const message of messages) {
                const one = await surface.wordMessage(wired, message, reader);

                worded.push(one);
              }

              return worded;
            }),
          readShortID: context.shortIDs.readShortID,
          start: processStart,
          knownTurns,
        });

        const ctx: WorkContext = {
          act: () => Promise.reject(new Error('a step acts only under a key')),
          read: (work) => context.read((tx) => loop.readPort(tx.wired, work)),
          write: (work) => step.commit((tx) => loop.runPort(tx.wired, work)),
          signal: step.stopped,
          log: context.log,
          get atMs() {
            return context.clock.now();
          },
        };

        const readChosen = (
          inTurn: ModelChoice | null,
        ): Promise<ChosenModel<Profile> | ModelWait> =>
          harness === null
            ? Promise.resolve(NO_MODEL_WAIT)
            : read((wired) =>
                options.readModel(wired, {
                  feature,
                  threadID,
                  ...(inTurn === null ? {} : { inTurn }),
                }),
              );

        const openProvider = async (
          chosen: ChosenModel<Profile>,
          signal: AbortSignal,
        ): ReturnType<LoopModel['openProvider']> => {
          // Before the look at the rules, so a rule that changes meanwhile is heard.
          waiting.add(threadID, running.lookAgain);

          invariant(harness !== null, 'a request goes out only on a model that is set');

          const opened = await openChosenProvider(chosen, {
            harness,
            openGuest: guests.open,
            openNetwork: () =>
              context.openNetwork({
                feature: chosen.owner ?? feature,
                work: MODEL_WORK,
                reaches: chosen.reaches,
                runsWhileHeld: running.options.runsWhileHeld !== undefined,
                signal,
              }),
          });

          if (opened.kind === 'open') {
            waiting.remove(threadID);
          }

          return opened;
        };

        const readModel = async (inTurn: ModelChoice | null): Promise<LoopModel | ModelWait> => {
          waiting.add(threadID, running.lookAgain);

          const kept = await readChosen(inTurn);

          // A turn that can't go on with the model it began with takes whatever is chosen now.
          const chosen = kept.kind === 'ready' || inTurn === null ? kept : await readChosen(null);

          if (chosen.kind !== 'ready') {
            return chosen;
          }

          // It stays listed until a request goes out, because a pause after refusals waits too.
          return {
            kind: 'ready',
            openProvider: (signal) => openProvider(chosen, signal),
            choice: chosen.choice,
            provider: chosen.provider,
            model: chosen.model,
            contextWindow: chosen.contextWindow,
            canLoadTools: chosen.canLoadTools ?? true,
            ...(chosen.connectedSeq === undefined ? {} : { connectedSeq: chosen.connectedSeq }),
            ...(chosen.pictures === undefined ? {} : { pictures: chosen.pictures }),
          };
        };

        const runtime: LoopRuntime = {
          readModel,
          guests,
          sleep: (durationMs, signal) => context.clock.sleep(durationMs, signal),
          hearPriced: async (wired, end) => {
            const { scopeID: _scopeID, sentTo, ...ended } = end;

            if (options.onRequestPriced !== undefined) {
              const failure = await loop.hearPriced(wired, options.onRequestPriced, {
                ...ended,
                ...sentTo,
                feature,
                threadID,
                run: step.thread.run,
              });

              if (failure !== null) {
                context.log('agent.request_hook_failed', { threadID, error: failure }, 'warn');
              }
            }
          },

          // Read for each turn, since a step may run several, and the user may change either between them.
          readDefinitions: async (asked) => {
            const now = await read(async (wired) => {
              const system = await running.options.renderSystem(
                running.binding.enterRead(wired),
                threadID,
              );

              return { system, list: await built.tools.readTools({ wired, ...asked }) };
            });

            return {
              system: now.system,
              loaded: now.list.loaded,
              carried: now.list.carried,
              groups: now.list.groups,
            };
          },
          context: started.sources,
          files: options.files ?? null,
          readShortID: context.shortIDs.readShortID,
          threadPictureLimit: options.pictureLimits?.[feature] ?? null,

          // Each read acts under a key of its own, so a rebuilt transcript never gets an old answer.
          actForContext: async (operation, input) => {
            if (!listContextOperations().includes(operation)) {
              return { kind: 'unreachable', operation };
            }

            const readID = await step.commit((tx) => Promise.resolve(tx.newID()));

            return step.act(`context/${readID}`, operation, input);
          },
          onUpdate: options.onUpdate ?? (() => {}),
          settings,
          timeZone: zone,
          ownerName: options.ownerName,
          active,
        };

        try {
          const ended = await runUntilHeard({
            interrupted: step.interrupted,
            runWork: () => runThreadWork(ctx, runtime, built.thread),
            writeHeard: () => ctx.write((tx) => writeInterrupt(tx, active, threadID)),
          });

          return ended.nextAtMs === null
            ? undefined
            : {
                nextAtMs: ended.nextAtMs,
                isTurnOpen: ended.isTurnOpen,
                ...(ended.isTurnFull ? { isTurnFull: true as const } : {}),
              };
        } finally {
          await guests.close();
        }
      };

      const ports: AgentPorts = {
        runTurns,
        eraseTranscript: (wired, threadID) =>
          loop.runPort(wired, (tx) => removeTranscript(tx, guest, threadID)),
        removeGuests: (wired, threadID) =>
          loop.runPort(wired, (tx) => removeGuests(tx, guest, threadID)),
        startFresh: loop.startFresh,
        probeInterrupted: loop.probeInterrupted,
      };

      interrupts.length = 0;

      const releases = uses.flatMap((installed) => {
        const use: object = installed.use;

        if (!isAttachable(use)) {
          return [];
        }

        interrupts.push(use[attachKey].interrupt);

        return [use[attachKey].attach(ports)];
      });

      const lookAgain = loop.buildLookWorker(options.modelWakesOn ?? [], waiting.lookAgain);

      return {
        works: [MODEL_WORK],
        workers: lookAgain === null ? [] : [lookAgain],
        stop: () => {
          for (const release of releases) {
            release();
          }

          return Promise.resolve([]);
        },
      };
    },
  };
}
