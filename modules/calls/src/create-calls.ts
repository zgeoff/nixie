import { agent } from '@heynixie/agent';
import { defineFeature } from '@heynixie/kernel';
import type { ActionOrigin, Actor, SubjectRef, WiredReadPort } from '@heynixie/kernel';
import { findAskingThread, threads } from '@heynixie/threads';
import invariant from 'tiny-invariant';
import { createBrowsers } from './browser/create-browsers.ts';
import type { BrowserHandlers, BrowserSocket } from './browser/create-browsers.ts';
import { parseListened } from './browser/parse-listened.ts';
import { MOST_WAITING_BYTES } from './constants.ts';
import { writeCallEnd } from './end/write-call-end.ts';
import { writeOldRingsEnded } from './end/write-old-rings-ended.ts';
import { CALL_MESSAGE_TYPES } from './messages/call-message-types.ts';
import { buildAllow } from './operations/build-allow.ts';
import { buildAnswer } from './operations/build-answer.ts';
import { buildBrief } from './operations/build-brief.ts';
import { buildChange } from './operations/build-change.ts';
import { buildDecline } from './operations/build-decline.ts';
import { buildGoodbye } from './operations/build-goodbye.ts';
import { buildHangUp } from './operations/build-hang-up.ts';
import { buildList } from './operations/build-list.ts';
import { buildListen } from './operations/build-listen.ts';
import { buildRead } from './operations/build-read.ts';
import { buildRing } from './operations/build-ring.ts';
import { buildStart } from './operations/build-start.ts';
import { addSpeechAccount } from './schema/add-speech-account.ts';
import { createCallsTables } from './schema/create-calls-tables.ts';
import { createToolUsesTable } from './schema/create-tool-uses-table.ts';
import { buildCallsSettings } from './settings/build-calls-settings.ts';
import { CALLS_PROJECTION } from './state/calls-projection.ts';
import { isCallThreadID } from './state/is-call-thread-id.ts';
import { readCall } from './state/read-call.ts';
import { readRunningCall } from './state/read-running-call.ts';
import { readSpeech } from './state/read-speech.ts';
import { SPEECH_PROJECTION } from './state/speech-projection.ts';
import { toCallID } from './state/to-call-id.ts';
import { TOOL_USES_PROJECTION } from './state/tool-uses-projection.ts';
import { writeSpeechChoice } from './state/write-speech-choice.ts';
import { runCallStep } from './step/run-call-step.ts';
import type { CallParts, CallsOptions, CallsScope, CallsTables } from './types.ts';

const HEAR_STOP_EVERY_MS = 60 * 60 * 1000;

interface SpeechPermission {
  readonly provider: string;
  readonly origin: string;
  readonly grantID: string;
}

// How many browsers a ring reached.
interface Rung {
  readonly cause: SubjectRef;
  readonly reached: number;
}

// The user talks with the assistant out loud from a browser, on a thread of the call's own, and the
// assistant can ring them.
export function createCalls(options: CallsOptions) {
  const speech = options.speech;
  const settings = buildCallsSettings(speech.suggestion);

  const kit = defineFeature<CallsTables>()({
    name: 'calls',

    subjects: {
      call: { shortIDPrefix: 'cal', forget: 'never' },
      settings: { shortIDPrefix: 'cst', forget: 'never' },
      speech: { shortIDPrefix: 'csp', forget: 'never' },
    },
    migrations: [
      ...settings.migrations,
      { name: 'create-calls', up: createCallsTables },
      { name: 'create-tool-uses', up: createToolUsesTable },
      { name: 'add-speech-account', up: addSpeechAccount },
    ],
    uses: {
      calls: threads.runners.use<CallsScope>({
        // The call, and the summary of the one before it.
        slots: 2,

        // The user goes on talking while nixie is paused.
        runsWhileHeld: true,
        reaches: async (tx) => {
          const running = await readRunningCall(tx);

          if (running === null) {
            return [];
          }

          const account = await readSpeech(tx, parts, running);

          return account === null
            ? []
            : [
                {
                  origin: account.origin,
                  coveredBy: account.actionID,
                  scope: {
                    uses: account.uses,
                    input: {
                      connectionID: account.connectionID,
                      purpose: 'live-speech',
                      provider: account.provider,
                      model: running.model,
                    },
                  },
                },
              ];
        },
        runStep: (step) => runCallStep(parts, step),
      }),
      messages: threads.messages.use(CALL_MESSAGE_TYPES),
      asks: agent.asks.use<CallsScope>(),
    },
  });

  const browsers = createBrowsers(options.clock);

  const stopping = new AbortController();

  // One function, so each round of the worker adds the same listener again and the signal keeps one.
  const abortStopping = (): void => {
    stopping.abort();
  };

  const parts: CallParts = {
    options,
    settings,
    threads: kit.uses.calls,
    messages: kit.uses.messages,
    asks: kit.uses.asks,
    browsers,
    stopping: stopping.signal,
    goodbyes: new Set(),
    log: options.log,
  };

  const feature = kit.feature({
    about:
      'voice calls with the user: ring them, pass something to a call, and find an earlier one.',
    operations: {
      'calls.start': kit.operation(buildStart(parts)),
      'calls.answer': kit.operation(buildAnswer(parts)),
      'calls.decline': kit.operation(buildDecline(parts)),
      'calls.hang-up': kit.operation(buildHangUp(parts)),
      'calls.listen': kit.operation(buildListen(parts)),
      'calls.read': kit.operation(buildRead(parts)),
      'calls.change': kit.operation(buildChange(parts)),
      'calls.allow': kit.operation(buildAllow(speech)),
      'calls.ring': kit.operation(buildRing(parts)),
      'calls.brief': kit.operation(buildBrief(parts)),
      'calls.list': kit.operation(buildList(parts)),
      'calls.goodbye': kit.operation(buildGoodbye(parts)),
    },
    projections: [
      kit.projection(settings.projection),
      kit.projection(CALLS_PROJECTION),
      kit.projection(SPEECH_PROJECTION),
      kit.projection(TOOL_USES_PROJECTION),
    ],
    workers: [
      kit.worker({
        name: 'end-rings',
        everyMs: 5000,
        runsWhileHeld: true,
        work: (context) => context.write((tx) => writeOldRingsEnded(tx, parts)),
      }),

      // A step hears of a stop only after the time to finish in, which is as long as a browser waits for
      // its call. A worker hears of it at once, so the call lets go and comes back with the next start.
      kit.worker({
        name: 'hear-stop',
        everyMs: HEAR_STOP_EVERY_MS,
        runsWhileHeld: true,
        work: (context) => {
          context.closing.addEventListener('abort', abortStopping, { once: true });

          return Promise.resolve();
        },
      }),
    ],
  });

  // Ends the call that the session carries, whichever browser signed it out or locked it.
  const endCarried = kit.port(async (tx, sessionID: string) => {
    const running = await readRunningCall(tx);

    if (running?.session_id === sessionID) {
      await writeCallEnd(tx, parts, { callID: running.call_id, endedBy: 'you' });
    }
  });

  return {
    feature,
    readSelection: kit.readPort(async (tx) => {
      const current = await settings.read(tx);

      return current.values;
    }),
    readLegacy: kit.readPort(async (tx) => {
      const row = await tx.db.selectFrom('calls_speech').selectAll().executeTakeFirst();

      return row === undefined
        ? null
        : {
            ref: row.key_ref,
            actionID: row.action_id,
            subjectID: row.subject_id,
            eventID: row.event_id,
          };
    }),
    bindLegacy: kit.port(async (tx, connectionID: string, permission: SpeechPermission | null) => {
      const updated = await settings.change(tx, { connectionID });

      invariant(updated.kind !== 'invalid', 'Could not bind the speech account.');

      const running = await readRunningCall(tx);

      if (running !== null && running.grant_id === null && permission !== null) {
        await writeSpeechChoice(tx, running.call_id, { connectionID, ...permission });
      }
    }),
    endForGrant: kit.port(async (tx, grantID: string, actor: Actor) => {
      const running = await readRunningCall(tx);

      if (running?.grant_id === grantID) {
        const endedBy = parts.options.isOwner(actor) ? 'you' : 'nixie';

        await writeCallEnd(tx, parts, { callID: running.call_id, endedBy });
      }
    }),
    endForAgent: kit.port(
      async (
        tx,
        retiring: SubjectRef,
        readCause: WiredReadPort<[threadID: string], readonly SubjectRef[]>,
      ) => {
        const running = await readRunningCall(tx);

        if (running === null) {
          return;
        }

        const cause = await readCause(tx.wired, running.thread_id);

        if (cause.some((subject) => subject.type === retiring.type && subject.id === retiring.id)) {
          await writeCallEnd(tx, parts, {
            callID: running.call_id,
            endedBy: 'nixie',
            agentRetired: true,
          });
        }
      },
    ),

    // The sound of a call, for the web server. A lock leaves it open, and a lock that the user presses
    // ends the call.
    sound: {
      operation: 'calls.listen',
      maxWaitingBytes: MOST_WAITING_BYTES,
      staysWhenLocked: true as const,
      open: (value: unknown, socket: BrowserSocket): BrowserHandlers =>
        browsers.join(parseListened(value).callID, socket),
    },
    handleSessionEnd: endCarried,
    handleLock: endCarried,

    // While the user talks, nothing else asks for them.
    isCallLive: kit.readPort(async (tx) => {
      const running = await readRunningCall(tx);

      return running?.state === 'connecting' || running?.state === 'live';
    }),

    // Asked as a push of the ring is about to go.
    isRinging: kit.readPort(async (tx, cause: SubjectRef) => {
      const call = await readCall(tx, cause.id);
      const kept = await settings.read(tx);

      return (
        call?.state === 'ringing' &&
        tx.nowMs < (call.ring_ends_at_ms ?? 0) &&
        !kept.values.doNotDisturb
      );
    }),
    noteRung: kit.port(async (tx, rung: Rung) => {
      const call = await readCall(tx, rung.cause.id);

      if (call?.state === 'ringing' && rung.reached === 0) {
        await writeCallEnd(tx, parts, {
          callID: call.call_id,
          endedBy: 'missed',
          isUnreached: true,
        });
      }
    }),

    // The session whose browser carries the live call, or null.
    readCallSession: kit.readPort(async (tx) => {
      const running = await readRunningCall(tx);

      return running?.state === 'live' ? running.session_id : null;
    }),

    // The thread that a call's own thread belongs to, and the inbox there of the agent on the call,
    // or null for a thread that is no call's.
    readCallParent: kit.readPort(async (tx, threadID: string) => {
      if (!isCallThreadID(threadID)) {
        return null;
      }

      const call = await readCall(tx, toCallID(threadID));

      return call === null
        ? null
        : { threadID: call.parent_thread_id, agentInboxID: call.agent_inbox_id };
    }),

    // The call that asked for the action, or null for an action that no call asked for.
    readAskingCall: kit.readPort(async (tx, action: Pick<ActionOrigin, 'cause'>) => {
      const threadID = findAskingThread(action.cause);

      if (threadID === null || !isCallThreadID(threadID)) {
        return null;
      }

      const call = await readCall(tx, toCallID(threadID));

      return call === null
        ? null
        : {
            callID: call.call_id,
            hasEnded: call.ended_by !== null,
            agentInboxID: call.agent_inbox_id,
          };
    }),
  };
}
