import type { PartReport, Scope, WiredRead, WiredTx } from '@heynixie/kernel';
import type { Message, Step } from '@heynixie/threads';
import invariant from 'tiny-invariant';
import { AGENT_SERVICE } from '../../constants.ts';
import { hideOperations } from '../../surfaces/hide-operations.ts';
import type { MessageReader } from '../../surfaces/types.ts';
import type { ModelChoice, ThreadMessage } from '../../types.ts';
import { bindShortIDs } from '../../words/bind-short-ids.ts';
import { makeFenceSource } from '../../words/make-fence-source.ts';
import { ASK_WORK } from '../asks/constants.ts';
import { createAsker } from '../asks/create-asker.ts';
import { buildLoopFeature } from '../build-loop-feature.ts';
import { DEFAULT_LOOP_SETTINGS, LOOP_KINDS, NO_MODEL_WAIT } from '../constants.ts';
import { readNewestOpening } from '../state/read-newest-opening.ts';
import { readRecordsSince } from '../state/read-records-since.ts';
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
import { writeStoppedRequest } from '../turn/write-stopped-request.ts';
import { writeStoppedTurn } from '../turn/write-stopped-turn.ts';
import type { LoopModel, LoopRequest, ModelWait } from '../types.ts';
import { attachKey, isAttachable } from './attach-key.ts';
import type { AgentPorts, RunningThreads } from './attach-key.ts';
import { bindLiveToolResults } from './bind-live-tool-results.ts';
import { buildStepThread } from './build-step-thread.ts';
import { createAgentReads } from './create-agent-reads.ts';
import { createGuestHolder } from './create-guest-holder.ts';
import { createHooks } from './create-hooks.ts';
import { createWaitingThreads } from './create-waiting-threads.ts';
import { openChosenProvider } from './open-chosen-provider.ts';
import { readIdleWake } from './read-idle-wake.ts';
import { runUntilHeard } from './run-until-heard.ts';
import { stopAgentUses } from './stop-agent-uses.ts';
import { toMessage } from './to-message.ts';
import type { AgentService, ChosenModel, LoopServiceOptions } from './types.ts';

// What the rules know a model's request by.
const MODEL_WORK = 'models.step';

// The agent as a service: it owns the transcript and agent.thread, and its own workers only wake turns that wait for a model and end asks. A
// feature's runner, which the threads service steps, calls it for each step.
export function createAgentService<Profile>(options: LoopServiceOptions<Profile>): AgentService {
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
    options.scrubber.scrubText,
  );

  const knownTurns = new Map<string, KnownTurn>();
  const knownRecords = new Map<string, readonly LoopRecord[]>();

  const waiting = createWaitingThreads();

  const settings = {
    ...DEFAULT_LOOP_SETTINGS,
    ...options.loop,
    silentAfterMs: options.silentAfterMs ?? DEFAULT_LOOP_SETTINGS.silentAfterMs,
  };

  type Reads = Pick<
    AgentService,
    'eraseTranscript' | 'openTools' | 'readOpenTurnID' | 'readRetry' | 'wordForUser' | 'wordMessage'
  > & {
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
    openTools: (step, listOptions) => {
      invariant(held.reads !== null, 'the agent has not started');

      return held.reads.openTools(step, listOptions);
    },
    readModelWait: (threadID) => knownTurns.get(threadID)?.waitsFor ?? null,
    wordForUser: (wired, message, threadID) => {
      invariant(held.reads !== null, 'the agent has not started');

      return held.reads.wordForUser(wired, message, threadID);
    },
    wordMessage: (wired, recent, threadID) => {
      invariant(held.reads !== null, 'the agent has not started');

      return held.reads.wordMessage(wired, recent, threadID);
    },
    eraseTranscript: (wired, feature, threadID) => {
      invariant(held.reads !== null, 'the agent has not started');

      return held.reads.eraseTranscript(wired, feature, threadID);
    },
    ...createAgentReads(loop, options.scrubber.scrubText),
    access: 'feature-code',
    ...(options.findUsesIssue === undefined ? {} : { check: options.findUsesIssue }),
    start: (uses, context) => {
      const words = options.words;

      words[bindShortIDs](context.shortIDs);

      const read = <T>(work: (wired: WiredRead) => Promise<T>) =>
        context.read((tx) => work(tx.wired));

      const surface = options.openSurfaces(
        {
          findListing: context.findListing,
          shortIDs: context.shortIDs,
          clock: context.clock,
          words,
          newFence: makeFenceSource(context.newID),
          read,
          log: context.log,
        },
        uses,
      );

      const hooks = createHooks(
        { ...options.model, onTranscriptOpened: options.onTranscriptOpened },
        loop,
        context,
      );

      const asker = createAsker({
        options,
        guest,
        loop,
        context,
        tellPriced: hooks.tellPriced,
      });

      const processStart: ProcessStart = {
        atMs: context.clock.now(),
        version: options.appVersion,
        outage: options.outage,
      };

      const readTurn = <T>(
        threadID: string,
        pick: (records: readonly LoopRecord[], nowMs: number) => T,
      ): Promise<T> =>
        context.read((tx) =>
          loop.readPort(tx.wired, async (ltx) => {
            const records = await readRecordsSince(ltx, threadID, LOOP_KINDS.turnEnded);

            return pick(pickCurrentTranscript(records), ltx.nowMs);
          }),
        );

      // Nothing asks for these words again, so they get one try.
      const wordOnce = async (
        wired: WiredRead,
        message: Message,
        to: Pick<MessageReader, 'threadID' | 'isForUser'>,
      ) => {
        const worded = await surface.wordMessage(wired, message, {
          ...to,
          findListing: context.findListing,
          triesOnce: true,
        });

        return worded.text;
      };

      const eraseTranscript: AgentService['eraseTranscript'] = async (wired, feature, threadID) => {
        const ended = await loop.readPort(wired, (tx) => readNewestOpening(tx, threadID));
        const erased = await loop.runPort(wired, (tx) => removeTranscript(tx, guest, threadID));

        if (ended !== null) {
          await hooks.tellOpened(wired, {
            feature,
            threadID,
            opened: null,
            endedID: ended.eventID,
          });
        }

        return erased;
      };

      held.reads = {
        eraseTranscript,

        // Without what only the model's context reads, as in a turn.
        openTools: (step, listOptions) =>
          surface.forStep(hideOperations(step, listContextOperations()), listOptions),
        readOpenTurnID: (threadID) =>
          readTurn(threadID, (records) => collectOpenTurn(records)?.turnID ?? null),
        readRetry: (threadID) =>
          readTurn(threadID, (records, nowMs) =>
            pickRetry(records, settings, nowMs, knownTurns.get(threadID) ?? null),
          ),
        readTurnsReport: () =>
          context.read((tx) =>
            loop.readPort(tx.wired, async (ltx) => {
              const records = await readRecordsSince(
                ltx,
                options.watchedThreadID,
                LOOP_KINDS.message,
              );

              return pickTurnsReport(records, settings.unansweredLimit);
            }),
          ),
        wordForUser: (wired, message, threadID) =>
          wordOnce(wired, message, { threadID, isForUser: true }),
        wordMessage: (wired, recent, threadID) => wordOnce(wired, toMessage(recent), { threadID }),
      };

      const runTurns = async <S extends Scope>(step: Step<S>, running: RunningThreads<S>) => {
        const threadID = step.thread.id;
        const feature = running.binding.feature;

        const started = await read(async (wired) => ({
          sources: await options.readContext(wired, feature, threadID),
          zone: await words.readZone(wired),
          idleWake: await readIdleWake(wired, running.options.idleWake, threadID),
        }));

        const guests = createGuestHolder(guest);
        const zone = started.zone;
        const reader: MessageReader = { threadID, findListing: context.findListing, zone };
        const live = options.pickLiveToolResults?.();

        const built = buildStepThread(step, running.options, {
          ...(started.idleWake === undefined ? {} : { idleWake: started.idleWake }),
          ...(live?.inputs === undefined ? {} : { liveInputs: live.inputs }),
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
          knownRecords,
          sleep: (durationMs, signal) => context.clock.sleep(durationMs, signal),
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
                options.model.readModel(wired, {
                  feature,
                  threadID,
                  ...(inTurn === null ? {} : { inTurn }),
                }),
              );

        const openProvider = async (
          chosen: ChosenModel<Profile>,
          signal: AbortSignal,
          readRequest: () => LoopRequest,
        ): ReturnType<LoopModel['openProvider']> => {
          const tellSent = hooks.tellSent;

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
            tellSent:
              tellSent === null
                ? null
                : (url, init) => {
                    const request = readRequest();

                    return request.skipCopy === true
                      ? Promise.resolve(init)
                      : tellSent({ feature, threadID, requestID: request.requestID }, url, init);
                  },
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
            openProvider: (signal, readRequest) => openProvider(chosen, signal, readRequest),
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
          actorID: step.capability.actor.id,
          readModel,
          guests,
          sleep: (durationMs, signal) => context.clock.sleep(durationMs, signal),
          hearPriced: async (wired, end) => {
            const { scopeID: _scopeID, sentTo, ...ended } = end;

            await hooks.tellPriced(wired, {
              ...ended,
              ...sentTo,
              feature,
              threadID,
              run: step.thread.run,
            });
          },
          hearOpened: (wired, opened) => hooks.tellOpened(wired, { ...opened, feature, threadID }),
          readCompactionBody: (wordCount) =>
            read(async (wired) => {
              const render = running.options.renderCompaction;

              if (render === undefined) {
                return null;
              }

              const body = await render(running.binding.enterRead(wired), threadID, {
                words: wordCount,
              });

              return options.scrubber.scrubText(body);
            }),

          // Read for each turn, since a step may run several, and the user may change either between them.
          readDefinitions: async (asked) => {
            const now = await read(async (wired) => {
              const tx = running.binding.enterRead(wired);

              const list = await built.tools.readTools({ wired, ...asked });

              const readPrompt = running.options.readPrompt;

              const prompt =
                readPrompt === undefined
                  ? { system: await running.options.renderSystem(tx, threadID) }
                  : await readPrompt(tx, threadID, {
                      tools: (asked.canLoad
                        ? await built.tools.readTools({ wired, canLoad: false, carried: [] })
                        : list
                      ).loaded,
                      capability: step.capability,
                    });

              const persona =
                'persona' in prompt
                  ? prompt.persona
                  : await running.options.readPersona?.(tx, threadID);

              return { ...prompt, persona: persona ?? null, ...list };
            });

            return now;
          },
          context: started.sources,
          files: options.files ?? null,
          ...(live === undefined
            ? {}
            : {
                liveToolResults: {
                  has: (name) => live.operations.has(name) || live.inputs?.has(name) === true,
                  keepInput: (name, input, newID) => {
                    const staging = live.inputs?.get(live.operations.get(name) ?? name);

                    return staging === undefined
                      ? input
                      : staging.keep(input, {
                          id: newID(),
                          actorID: step.origin.actor.id,
                          threadID,
                        });
                  },
                  read: bindLiveToolResults(step, live, { read }, options.scrubber.scrubText),
                  newFence: makeFenceSource(context.newID),
                },
              }),
          readShortID: context.shortIDs.readShortID,
          threadPictureLimit: options.pictureLimits?.[feature] ?? null,

          // Each read acts under a key of its own, so a rebuilt transcript never gets an old answer.
          actForContext: (signal) => async (operation, input) => {
            if (signal.aborted) {
              return { kind: 'stopped', hasBegun: false };
            }

            if (!listContextOperations().includes(operation)) {
              return { kind: 'unreachable', operation };
            }

            const readID = await step.commit((tx) => Promise.resolve(tx.newID()));

            return step.act(`context/${readID}`, operation, input, { signal });
          },
          onUpdate: options.onUpdate ?? (() => {}),
          settings,
          timeZone: zone,
          ownerName: options.ownerName,
          agentName: options.scrubber.scrubText(step.origin.actor.label),
          active,
        };

        try {
          const ended = await runUntilHeard({
            interrupted: step.interrupted,
            runWork: () => runThreadWork(ctx, runtime, built.thread),
            writeHeard: () => ctx.write((tx) => writeInterrupt(tx, active, threadID)),
          });

          if (!ended.isTurnOpen) {
            knownTurns.delete(threadID);
            waiting.remove(threadID);

            for (const input of live?.inputs?.values() ?? []) {
              input.clear(threadID);
            }
          }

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
        eraseTranscript,
        runAsk: asker.ask,
        closeEnded: async (wired, ended) => {
          const request = await loop.runPort(wired, async (tx) => {
            tx.afterCommit(() => {
              for (const input of options.pickLiveToolResults?.()?.inputs?.values() ?? []) {
                input.clear(ended.threadID);
              }

              knownTurns.delete(ended.threadID);
              knownRecords.delete(ended.threadID);
              waiting.remove(ended.threadID);
            });

            await removeGuests(tx, guest, ended.threadID);

            const stopped = await writeStoppedRequest(tx, ended.threadID);

            if (ended.endsTurn === true) {
              await writeInterrupt(tx, active, ended.threadID);
              await writeStoppedTurn(tx, ended.threadID, options.onUpdate);
            }

            return stopped;
          });

          if (request !== null) {
            await hooks.tellPriced(wired, {
              ...request,
              feature: ended.feature,
              threadID: ended.threadID,
              run: ended.run,
            });
          }
        },
        writeDraftInterrupt: (wired, inboxID, post) =>
          loop.runPort(wired, (tx) => writeInterrupt(tx, active, inboxID, post)),
        startFresh: loop.startFresh,
        readTurnState: loop.readTurnState,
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

      const lookAgain = loop.buildLookWorker(options.model.wakesOn ?? [], waiting.lookAgain);

      return {
        works: [MODEL_WORK, ASK_WORK],
        workers: [loop.buildAskWorker(asker.runUpkeep), ...(lookAgain === null ? [] : [lookAgain])],
        stop: () => stopAgentUses(releases),
      };
    },
  };
}
