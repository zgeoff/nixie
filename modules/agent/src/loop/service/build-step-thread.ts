import type { ActionResult, Scope, ShortIDs } from '@heynixie/kernel';
import type { Message, OverLimit, Step } from '@heynixie/threads';
import { findMessageType } from '@heynixie/threads';
import { match } from 'ts-pattern';
import { actOnce } from '../../act-once.ts';
import type { RequestVerdict, ThreadMessage, ToolStep, ToolSurface, ToolUse } from '../../types.ts';
import { CUT_ACTION_TEXT } from '../constants.ts';
import type { LoopRecord } from '../state/types.ts';
import type { KeyedUse, KnownTurn, LoopThread, ProcessStart } from '../turn/types.ts';
import { waitForAbort } from '../turn/wait-for-abort.ts';
import type { LiveToolInput } from '../types.ts';
import { readCutActionID } from './read-cut-action-id.ts';
import type { ModelThreadsOptions } from './types.ts';

// Asks for the action of one tool use.
type AskAction = (operation: string, input: unknown) => Promise<ActionResult | OverLimit>;

export interface StepThreadParts {
  readonly forStep: (step: ToolStep) => ToolSurface;
  readonly liveInputs?: ReadonlyMap<string, LiveToolInput>;

  // The operations that only a context source runs, so the model is offered none of them.
  readonly hiddenOperations: readonly string[];
  readonly wordMessages: (messages: readonly Message[]) => Promise<readonly ThreadMessage[]>;
  readonly readShortID: ShortIDs['readShortID'];
  readonly start: ProcessStart;
  readonly knownTurns: Map<string, KnownTurn>;
  readonly knownRecords: Map<string, readonly LoopRecord[]>;
  readonly sleep: (durationMs: number, signal: AbortSignal) => Promise<void>;
}

// What a use comes to when nobody waits for its action any more.
const CUT_USE: KeyedUse = {
  outcome: { kind: 'failed', text: CUT_ACTION_TEXT, isError: true, sources: [] },
  isCut: true,
  questionShortID: null,
};

// One step of the threads service, as the thread the loop reads and answers. Work with a run ends by
// itself and has a limit. A thread without one is there for good, so it keeps trying, and is told
// when its transcript is nearly full.
export function buildStepThread<S extends Scope>(
  step: Step<S>,
  options: ModelThreadsOptions<S>,
  parts: StepThreadParts,
): { readonly thread: LoopThread; readonly tools: ToolSurface } {
  const threadID = step.thread.id;
  const run = step.thread.run;
  const configuredWake = options.idleWake;

  const idleWake =
    configuredWake?.threadID === undefined || configuredWake.threadID === threadID
      ? configuredWake
      : undefined;

  const readAudience = options.readAudience;
  const onTurnEnded = options.onTurnEnded;
  const onRequestEnded = options.onRequestEnded;

  const held = new Map<string, Message>();

  // How each tool use under way asks for its action, by the use's ID.
  const asks = new Map<string, AskAction>();

  // What each tool use under way learns from its action, by the use's ID.
  const hearings = new Map<string, (result: ActionResult) => void>();

  const readBegun = async (key: string, operation: string) => {
    const found = await step.findAction(key, operation);

    if (found !== null) {
      hearings.get(key)?.(found);
    }

    return found;
  };

  const tools = parts.forStep({
    thread: step.thread,
    stopped: step.stopped,
    findAction: readBegun,
    act: (key, operation, input) => {
      const ask = asks.get(key);

      return ask === undefined
        ? Promise.reject(new Error('a tool acts only for a use under way, under its ID'))
        : ask(operation, input);
    },
    capability: {
      ...step.capability,
      listOffered: async (wired) => {
        const offered = await step.capability.listOffered(wired);

        return offered.flatMap((listing) => {
          if (parts.hiddenOperations.includes(listing.operation)) {
            return [];
          }

          const live = parts.liveInputs?.get(listing.operation);

          return [live === undefined ? listing : { ...listing, input: live.schema }];
        });
      },
      findListing: (name) => {
        const found = step.capability.findListing(name);

        return found === null || parts.hiddenOperations.includes(found.operation) ? null : found;
      },
    },
  });

  // One use through the surface, with each action asked for as ask says. It returns null when ask
  // found no action.
  const useThrough = async (
    use: ToolUse,
    ask: (operation: string, input: unknown) => Promise<ActionResult | OverLimit | null>,
  ): Promise<KeyedUse | null> => {
    const heard: { isCut: boolean; isMissing: boolean; questionShortID: string | null } = {
      isCut: false,
      isMissing: false,
      questionShortID: null,
    };

    const hearResult = (result: ActionResult | OverLimit) => {
      heard.isCut = result.kind === 'failed' && result.reason === CUT_ACTION_TEXT;
      heard.questionShortID = result.kind === 'asked' ? result.shortID : null;
    };

    hearings.set(use.toolUseID, hearResult);

    asks.set(use.toolUseID, async (operation, input) => {
      const result = await ask(operation, input);

      if (result === null) {
        heard.isMissing = true;

        return { kind: 'unreachable', operation };
      }

      hearResult(result);

      return result;
    });

    const outcome = await tools.use(use);

    return heard.isMissing
      ? null
      : { outcome, isCut: heard.isCut, questionShortID: heard.questionShortID };
  };

  // Runs a use, and stops waiting for it once the user interrupts. An action already over still
  // gives its result, and one that never began never begins. One that may have gone out before a
  // restore never begins either, and reads as one that a crash cut.
  const runUncut = async (use: ToolUse, askedSeq: number, interrupted: AbortSignal) => {
    let begun: string | null = null;

    const action: { state: 'waiting' | 'running' | 'over' | 'lost'; operation: string } = {
      state: 'waiting',
      operation: '',
    };

    const signal = AbortSignal.any([use.signal, interrupted]);

    const using = useThrough({ ...use, signal }, async (operation, input) => {
      action.operation = operation;

      const mayHaveActed = await step.mayHaveActed(use.toolUseID, operation, askedSeq);

      if (mayHaveActed) {
        action.state = 'lost';

        return null;
      }

      if (interrupted.aborted) {
        return null;
      }

      action.state = 'running';

      const acting = {
        findAction: step.findAction,
        act: (key: string, name: string, given: unknown) =>
          step.act(key, name, given, {
            signal: interrupted,
            onStarted: (id) => {
              begun = id;
            },
          }),
      };

      const result = await actOnce(acting, use.toolUseID, operation, input);

      action.state = 'over';

      return result;
    });

    const waitForCut = async () => {
      await waitForAbort(interrupted);

      return match(action.state)
        .returnType<Promise<KeyedUse | null> | KeyedUse | 'cut' | null>()
        .with('waiting', () => null)
        .with('running', () => 'cut')
        .with('lost', () => CUT_USE)
        .with('over', () => using)
        .exhaustive();
    };

    const used = await Promise.race([using, waitForCut()]);

    if (used === 'cut') {
      const actionID = await readCutActionID({
        readStarted: () => begun,
        findAction: () => step.findAction(use.toolUseID, action.operation),
        sleep: parts.sleep,
      });

      return actionID === null
        ? CUT_USE
        : { ...CUT_USE, outcome: { ...CUT_USE.outcome, actionID } };
    }

    return action.state === 'lost' ? CUT_USE : used;
  };

  const thread: LoopThread = {
    threadID,
    cause: step.capability.cause,
    ...(run === null ? {} : { scopeID: run.id }),
    ...(idleWake === undefined ? {} : { idleWake }),
    ...(readAudience === undefined
      ? {}
      : { readAudience: (wired) => readAudience(wired, threadID) }),
    reserveReply: (wired) => step.within(wired, (tx) => tx.reserveReply()),
    say: (wired, reply) =>
      step.within(wired, async (tx) => {
        await options.onReplied?.(tx, {
          threadID,
          messageID: reply.reservation.messageID,
          run,
          model: reply.model,
          key: reply.key,
          ...(reply.audienceMembershipIDs === undefined
            ? {}
            : { audienceMembershipIDs: reply.audienceMembershipIDs }),
          text: reply.text,
          isFinal: reply.isFinal,
        });

        return tx.say({ text: reply.text }, reply.reservation);
      }),
    ...(onTurnEnded === undefined
      ? {}
      : {
          // A turn of an earlier run ends here too, and whoever ended that run has had its say.
          turnEnded: async (wired, end) => {
            if (end.scopeID === run?.id) {
              await step.within(wired, (tx) =>
                onTurnEnded(tx, {
                  threadID,
                  run,
                  turnID: end.turnID,
                  outcome: end.outcome,
                  ...(end.interruptedBy === undefined ? {} : { interruptedBy: end.interruptedBy }),
                  failure: end.failure ?? null,
                }),
              );
            }
          },
        }),
    ...(onRequestEnded === undefined
      ? {}
      : {
          requestEnded: (wired, end) => {
            const { scopeID, ...ended } = end;

            return scopeID === run?.id
              ? step.within(wired, (tx) => onRequestEnded(tx, { ...ended, threadID, run }))
              : Promise.resolve<RequestVerdict>('limit');
          },
        }),
    step: {
      start: parts.start,
      isLasting: run === null,
      openedAtMs: step.thread.openedAtMs,
      runsWhileHeld: options.runsWhileHeld ?? null,
      knownTurns: parts.knownTurns,
      knownRecords: parts.knownRecords,
      readKept: async (key, toolName) => {
        const operation = tools.findOperationName(toolName);

        if (operation === null) {
          return null;
        }

        const result = await step.findAction(key, operation);

        if (result === null) {
          return null;
        }

        const shortID = await readActionID(result, parts.readShortID);

        return { tool: toolName, result, shortID };
      },
      isInterrupted: () => step.interrupted.aborted,
      readUnread: async () => {
        const unread = await step.unread();

        for (const message of unread) {
          held.set(message.id, message);
        }

        const worded = await parts.wordMessages(unread);

        return worded.flatMap((message, index) => {
          const read = unread[index];

          return read === undefined
            ? []
            : [
                {
                  ...message,
                  wakesAtMs: read.wakesAtMs,
                  ...(read.wakeLimitReached === true ? { wakeLimitReached: true } : {}),
                  seq: read.seq,
                  isFromUser: read.from.kind === 'user',
                  endsBatch: findMessageType(read)?.endsBatch === true,
                },
              ];
        });
      },
      readPast: async (afterMessageID, limit) => {
        const past = await step.readPast(afterMessageID, limit);

        return parts.wordMessages(past);
      },
      take: (wired, messages) =>
        step.within(wired, (tx) =>
          tx.take(messages.flatMap((message) => held.get(message.messageID) ?? [])),
        ),
      runKeyed: runUncut,
      readKeyed: (use) => useThrough(use, (operation) => step.findAction(use.toolUseID, operation)),
    },
  };

  return { thread, tools };
}

function readActionID(
  result: ActionResult,
  readShortID: ShortIDs['readShortID'],
): Promise<string | null> {
  if (result.kind === 'asked') {
    return Promise.resolve(result.shortID);
  }

  return 'actionID' in result
    ? readShortID({ type: 'kernel.action', id: result.actionID })
    : Promise.resolve(null);
}
