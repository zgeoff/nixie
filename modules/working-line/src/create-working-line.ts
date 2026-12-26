import { agent } from '@heynixie/agent';
import { defineFeature } from '@heynixie/kernel';
import type { ReadTx, SubjectRef, WorkerContext } from '@heynixie/kernel';
import { toErrorFields } from '@heynixie/logger';
import { THREAD_SUBJECT_TYPE } from '@heynixie/threads';
import { match } from 'ts-pattern';
import { ANSWER_WITHIN_MS, INSTRUCTIONS, WORKING_LINE_NAME } from './constants.ts';
import { createOpenTurns } from './create-open-turns.ts';
import { formatCalls } from './format-calls.ts';
import { pickLineStep } from './pick-line-step.ts';
import type { LineStep } from './pick-line-step.ts';
import { pickLine } from './pick-line.ts';
import type { OpenTurn, TurnStart, WorkingLineOptions } from './types.ts';

// How many of the turn's newest calls the model reads.
const CALLS_READ = 4;

interface LineScope {
  readonly name: typeof WORKING_LINE_NAME;
  readonly tables: object;
  readonly subjects: never;
}

type LineContext = Pick<WorkerContext<LineScope>, 'read' | 'closing' | 'log'>;

// One short phrase about what the assistant is doing now, for the pages that show its thread. Nothing
// stores a line, and the assistant never reads one.
export function createWorkingLine(options: WorkingLineOptions) {
  const asks = agent.asks.use<LineScope>();

  const kit = defineFeature<object>()({
    name: WORKING_LINE_NAME,
    subjects: {},
    migrations: [],
    uses: { asks },
  });

  const turns = createOpenTurns(options);

  const readStep = async (context: LineContext, turn: OpenTurn): Promise<LineStep> => {
    const seen = await context.read(async (tx) => {
      const start = await (turn.start ?? readStart(tx, options, turn));
      const questions = await options.readWaitingQuestions(tx.wired);
      const lastForgetSeq = await tx.readLastForgetSeq();

      return { start, lastForgetSeq, hasCard: questions.some((card) => isAbout(card.cause, turn)) };
    });

    if (seen.start === null) {
      return { kind: 'wait', untilMs: null };
    }

    turn.start = seen.start;

    return pickLineStep({
      nowMs: options.clock.now(),
      start: seen.start,
      lastForgetSeq: seen.lastForgetSeq,
      hasCard: seen.hasCard,
      turn: { ...turn, isAsking: turn.asking !== null },
      askedAtMs: turns.readAskedAtMs(turn.threadID),
    });
  };

  // The line that the model writes about the turn's newest calls, or null for none.
  const askForLine = async (
    context: LineContext,
    turn: OpenTurn,
    signal: AbortSignal,
  ): Promise<string | null> => {
    const seen = await context.read(async (tx) => {
      const query = { threadID: turn.threadID, turn: 'open', limit: CALLS_READ } as const;

      const read = await options.readToolUses(tx.wired, query);
      const persona = await options.readPersona(tx.wired);
      const lastForgetSeq = await tx.readLastForgetSeq();

      return { read, persona, lastForgetSeq };
    });

    const read = seen.read;

    if (read.turn?.turnID !== turn.turnID || read.calls.length === 0) {
      return null;
    }

    // Something may have been forgotten since the round looked, and other calls may still quote it.
    if (seen.lastForgetSeq > read.turn.startedSeq) {
      return null;
    }

    const answered = await asks.ask({
      role: 'small',
      system: `${seen.persona}\n\n${INSTRUCTIONS}`.trim(),
      prompt: formatCalls(read.calls, options.pickRunningInput),
      maxTokens: 256,
      signal,
    });

    return answered.kind === 'answered' ? pickLine(answered.text) : null;
  };

  // Runs beside the rounds, so a card or a forget still takes a line away while a model is slow.
  const runAsk = async (
    context: LineContext,
    turn: OpenTurn,
    asking: AbortController,
  ): Promise<void> => {
    const over = new AbortController();
    const late = new AbortController();

    const endLate = async (): Promise<void> => {
      await options.clock.sleep(ANSWER_WITHIN_MS, over.signal);

      late.abort();
    };

    void endLate();

    try {
      const line = await askForLine(
        context,
        turn,
        AbortSignal.any([asking.signal, late.signal, context.closing]),
      );

      // A card may have come since, or a forget.
      const step = line === null ? null : await readStep(context, turn);

      if (turn.asking === asking && (step === null || step.kind === 'wait')) {
        turns.updateLine(turn, line);
      }
    } catch (error) {
      if (!context.closing.aborted) {
        context.log('workingline.ask_failed', { ...toErrorFields(error) }, 'warn');
      }

      // The line that shows is about older work.
      if (turn.asking === asking) {
        turns.updateLine(turn, null);
      }
    } finally {
      over.abort();

      if (turn.asking === asking) {
        turn.asking = null;
      }
    }
  };

  const startAsk = (context: LineContext, turn: OpenTurn): void => {
    const asking = new AbortController();

    turn.asking = asking;
    turn.askedChanges = turn.changes;

    turns.noteAsked(turn.threadID, options.clock.now());
    void runAsk(context, turn, asking);
  };

  const runTurn = async (context: LineContext, turn: OpenTurn): Promise<number | null> => {
    const step = await readStep(context, turn);

    // The turn may have ended, or its last page may have left, while this read.
    if (!turns.isOpen(turn) || options.watchers.read(turn.threadID) === 0) {
      return null;
    }

    return match(step)
      .with({ kind: 'stay-quiet' }, () => {
        turn.isQuiet = true;

        turns.clear(turn);

        return null;
      })
      .with({ kind: 'clear' }, () => {
        turns.clear(turn);

        return null;
      })
      .with({ kind: 'ask' }, () => {
        startAsk(context, turn);

        return null;
      })
      .with({ kind: 'wait' }, (wait) => {
        if (turn.isDueAgain) {
          turns.updateLine(turn, turn.line);
        }

        return wait.untilMs;
      })
      .exhaustive();
  };

  const feature = kit.feature({
    operations: {},
    workers: [
      {
        name: 'write',

        // It reads nothing while nobody watches an open turn.
        everyMs: 3000,

        // The user's own turn goes on in a pause.
        runsWhileHeld: true,
        wakesOn: { forgets: true },
        work: async (context) => {
          const dueAtMs: number[] = [];

          for (const turn of turns.listWatched()) {
            const untilMs = await runTurn(context, turn);

            if (untilMs !== null) {
              dueAtMs.push(untilMs);
            }
          }

          return { nextAtMs: dueAtMs.length === 0 ? null : Math.min(...dueAtMs) };
        },
      },
    ],
  });

  return { feature, noteUpdate: turns.noteUpdate };
}

// Reads every record of the thread, so a turn asks for it once.
async function readStart(
  tx: Pick<ReadTx<LineScope>, 'wired'>,
  options: WorkingLineOptions,
  turn: OpenTurn,
): Promise<TurnStart | null> {
  const read = await options.readToolUses(tx.wired, {
    threadID: turn.threadID,
    turn: 'open',
    limit: 0,
  });

  return read.turn?.turnID === turn.turnID
    ? { atMs: read.turn.startedAtMs, seq: read.turn.startedSeq }
    : null;
}

function isAbout(cause: readonly SubjectRef[], turn: OpenTurn): boolean {
  return cause.some(
    (subject) => subject.type === THREAD_SUBJECT_TYPE && subject.id === turn.threadID,
  );
}
