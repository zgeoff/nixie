import type { ActionResult, Scope, ShortIDs } from '@heynixie/kernel';
import type { Message, Step } from '@heynixie/threads';
import { match } from 'ts-pattern';
import type { RequestVerdict, ThreadMessage, ToolSurfaceFor, ToolUse } from '../../types.ts';
import { CUT_ACTION_TEXT } from '../constants.ts';
import type {
  KeyedUse,
  KnownTurn,
  LoopThread,
  ProcessStart,
  UnreadMessage,
} from '../turn/types.ts';
import { waitForAbort } from '../turn/wait-for-abort.ts';
import type { ModelThreadsOptions } from './types.ts';

export interface StepThreadParts {
  readonly system: string;
  readonly tools: ToolSurfaceFor;

  // The operations that only a context source runs, so the model is offered none of them.
  readonly hiddenOperations: readonly string[];
  readonly wordMessage: (message: Message) => Promise<ThreadMessage>;
  readonly readShortID: ShortIDs['readShortID'];
  readonly start: ProcessStart;
  readonly knownTurns: Map<string, KnownTurn>;
}

// What a use comes to when nobody waits for its action any more.
const CUT_USE: KeyedUse = {
  outcome: { kind: 'failed', text: CUT_ACTION_TEXT, isError: true, sources: [], isPrivate: false },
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
): LoopThread {
  const threadID = step.thread.id;
  const run = step.thread.run;
  const idleWake = options.idleWake;
  const onTurnEnded = options.onTurnEnded;
  const onRequestEnded = options.onRequestEnded;

  const held = new Map<string, Message>();

  const shared = {
    cause: step.capability.cause,
    onlyUses: step.capability.onlyUses,
    list: () =>
      step.capability
        .list()
        .filter((listing) => !parts.hiddenOperations.includes(listing.operation)),
  };

  // One use through the surface, with each action asked for as ask says. It returns null when ask
  // found no action.
  const useThrough = async (
    use: ToolUse,
    ask: (operation: string, input: unknown) => Promise<ActionResult | null>,
  ): Promise<KeyedUse | null> => {
    const heard: { isCut: boolean; isMissing: boolean; questionShortID: string | null } = {
      isCut: false,
      isMissing: false,
      questionShortID: null,
    };

    const surface = parts.tools({
      threadID,
      capability: {
        ...shared,
        actByName: async (operation, input) => {
          const result = await ask(operation, input);

          if (result === null) {
            heard.isMissing = true;

            return { kind: 'unreachable', operation };
          }

          heard.isCut = result.kind === 'failed' && result.reason === CUT_ACTION_TEXT;
          heard.questionShortID = result.kind === 'asked' ? result.shortID : null;

          return result;
        },
      },
    });

    const outcome = await surface.use(use);

    return heard.isMissing
      ? null
      : { outcome, isCut: heard.isCut, questionShortID: heard.questionShortID };
  };

  // Runs a use, and stops waiting for it once the user interrupts. An action already over still
  // gives its result, and one that never began never begins.
  const runUncut = (key: string, use: ToolUse, interrupted: AbortSignal) => {
    const action: { state: 'waiting' | 'running' | 'over' } = { state: 'waiting' };

    const using = useThrough(use, async (operation, input) => {
      if (interrupted.aborted) {
        return null;
      }

      action.state = 'running';

      const result = await runOnce(step, key, operation, input);

      action.state = 'over';

      return result;
    });

    const waitForCut = async () => {
      await waitForAbort(interrupted);

      return match(action.state)
        .returnType<Promise<KeyedUse | null> | KeyedUse | null>()
        .with('waiting', () => null)
        .with('running', () => CUT_USE)
        .with('over', () => using)
        .exhaustive();
    };

    return Promise.race([using, waitForCut()]);
  };

  return {
    threadID,
    system: parts.system,
    ...(run === null
      ? { hasHeadsUp: true, keepsRetrying: true, requestLimit: null }
      : { scopeID: run.id }),
    ...(idleWake === undefined ? {} : { idleWake, canEndSilently: true }),
    receiptType: 'threads.message',
    capability: {
      ...shared,
      actByName: () => Promise.reject(new Error('a step acts only under a key')),
    },
    read: () => Promise.reject(new Error('a step reads its thread through the threads service')),
    deliver: async (wired, reply) => {
      const receipt = await step.within(wired, async (tx) => {
        const copies = await options.onReplied?.(tx, {
          threadID,
          run,
          key: reply.key,
          text: reply.text,
          isFinal: reply.final,
        });

        return tx.say({ text: reply.text, copies: copies ?? [] });
      });

      return { kind: 'accepted', receipt };
    },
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
      runsWhileHeld: options.runsWhileHeld === true,
      knownTurns: parts.knownTurns,
      readKept: async (key, toolName) => {
        const listing = step.capability.list().find((candidate) => candidate.toolName === toolName);

        if (listing === undefined) {
          return null;
        }

        const result = await step.findAction(key, listing.operation);

        if (result === null) {
          return null;
        }

        const shortID = await readActionID(result, parts.readShortID);

        return { operation: listing.operation, result, shortID };
      },
      isInterrupted: () => step.interrupted.aborted,
      readUnread: async () => {
        const unread = await step.unread();

        for (const message of unread) {
          held.set(message.id, message);
        }

        return Promise.all(unread.map((message) => wordUnread(message, parts.wordMessage)));
      },
      readPast: async (afterMessageID, limit) => {
        const past = await step.readPast(afterMessageID, limit);

        return Promise.all(past.map((message) => parts.wordMessage(message)));
      },
      take: (wired, messages) =>
        step.within(wired, (tx) =>
          tx.take(messages.flatMap((message) => held.get(message.messageID) ?? [])),
        ),
      runKeyed: runUncut,
      readKeyed: (key, use) => useThrough(use, (operation) => step.findAction(key, operation)),
    },
  };
}

// An action whose input reads differently after a restart, such as a time in a zone that changed,
// still counts as the one its key began.
async function runOnce<S extends Scope>(
  step: Step<S>,
  key: string,
  operation: string,
  input: unknown,
): Promise<ActionResult> {
  const result = await step.act(key, operation, input);

  if (result.kind !== 'diverged') {
    return result;
  }

  const began = await step.findAction(key, operation);

  return began ?? result;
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

async function wordUnread(
  message: Message,
  wordMessage: StepThreadParts['wordMessage'],
): Promise<UnreadMessage> {
  const worded = await wordMessage(message);

  return { ...worded, wakesAtMs: message.wakesAtMs };
}
