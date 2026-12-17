import type { JournalKey } from '@heynixie/kernel';
import type { Clock } from '@zgeoff/std';
import { match } from 'ts-pattern';
import { readJournalRows, startJournalHost } from './start-journal-host.ts';
import type { StartedJournalHost } from './start-journal-host.ts';

export type JournalRetry =
  | { readonly kind: 'never' }
  | { readonly kind: 'repeatable' }
  | { readonly kind: 'with-key'; readonly windowMs: number };

interface AnswerStep {
  readonly kind: 'answer';
  readonly questionID: string;
  readonly choice: string;
  readonly journal?: JournalKey | undefined;
  readonly background?: boolean | undefined;
}

export type JournalStep =
  | {
      readonly kind: 'act';
      readonly operation: string;
      readonly input: unknown;
      readonly journal?: JournalKey | undefined;
    }
  | AnswerStep
  | { readonly kind: 'settle' }
  | { readonly kind: 'rows' }
  | { readonly kind: 'hold' };

export interface JournalRun {
  readonly dataPath: string;
  readonly serviceURL: string;
  readonly atMs: number;
  readonly retry: JournalRetry;
  readonly steps: readonly JournalStep[];

  // Told each result, prepare and late notice, then the kernel's rows.
  readonly printLine: (line: object) => void;

  // Times how long the host takes to settle, while the host's own time stands still.
  readonly clock: Clock;
  readonly fetch: (url: URL, init: RequestInit) => Promise<Response>;
}

// Starts the journal host at the given time, runs each step in order, then reads the kernel's rows,
// stops and prints them. A hold step never ends.
export async function runJournalSteps(run: JournalRun): Promise<void> {
  const started = await startJournalHost({
    dataPath: run.dataPath,
    serviceURL: run.serviceURL,
    atMs: run.atMs,
    retry: run.retry,
    questionLifetimeMs: 60_000,
    onPrepare: (noteID) => {
      run.printLine({ kind: 'prepared', noteID });
    },
    onNotice: (notice) => {
      run.printLine({
        kind: 'notice',
        actionID: notice.actionID,
        result: notice.result.kind,
        outcome: notice.result.kind === 'sent' ? notice.result.outcome.kind : null,
      });
    },
    fetch: run.fetch,
  });

  for (const step of run.steps) {
    await match(step)
      .with({ kind: 'act' }, async (act) => {
        const result = await started.act(act.operation, act.input, act.journal);

        run.printLine({ kind: 'result', result });
      })
      .with({ kind: 'answer' }, async (answer) => {
        const answering = runAnswer(started, answer, run.printLine);

        if (answer.background !== true) {
          await answering;
        }
      })
      .with({ kind: 'settle' }, () => waitForSettled(started, run))
      .with({ kind: 'rows' }, async () => {
        run.printLine({ kind: 'rows', rows: await readJournalRows(started.store) });
      })
      .with({ kind: 'hold' }, () => new Promise(() => {}))
      .exhaustive();
  }

  const finalRows = await readJournalRows(started.store);

  await started.host.stop();

  run.printLine({ kind: 'rows', rows: finalRows });
}

// Answers a question with the description the owner saw, and prints the answer's result.
async function runAnswer(
  started: StartedJournalHost,
  answer: AnswerStep,
  printLine: (line: object) => void,
): Promise<void> {
  const rows = await readJournalRows(started.store);

  const question = rows.questions.find((row) => row.question_id === answer.questionID);

  const result = await started.act(
    'kernel.answer',
    {
      questionID: answer.questionID,
      choice: answer.choice,
      seenDescriptionVersion: question?.description_version ?? null,
    },
    answer.journal,
  );

  printLine({ kind: 'result', result });
}

const settleCheckMs = 20;

// Inside the test's limit, so a host that never settles fails with its rows.
const settleLimitMs = 3000;

// Settled for now once no send runs or is due, and no open question is past its expiry.
async function waitForSettled(started: StartedJournalHost, run: JournalRun): Promise<void> {
  const atMs = run.atMs;
  const deadlineMs = run.clock.now() + settleLimitMs;

  let rows = await readJournalRows(started.store);

  while (
    rows.sends.some(
      (send) =>
        send.state === 'attempting' ||
        (['queued', 'unknown'].includes(send.state) &&
          send.next_attempt_at_ms !== null &&
          send.next_attempt_at_ms <= atMs),
    ) ||
    rows.questions.some(
      (question) =>
        question.state === 'open' &&
        question.expires_at_ms !== null &&
        question.expires_at_ms <= atMs,
    )
  ) {
    if (run.clock.now() > deadlineMs) {
      throw new Error(
        `the host did not settle within ${settleLimitMs} ms: ${JSON.stringify(rows)}`,
      );
    }

    await run.clock.sleep(settleCheckMs);

    rows = await readJournalRows(started.store);
  }
}
