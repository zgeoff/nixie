// The heavy test runs this as nixie's process. It starts the journal host at the given time, runs
// each step in order, printing one JSON line per result, prepare and late notice, then reads the
// kernel's rows, stops and prints them. A hold step waits until the test kills the process.
import type { JournalKey } from '@heynixie/kernel';
import { match } from 'ts-pattern';
import { z } from 'zod';
import { readJournalRows, startJournalHost } from './start-journal-host.ts';

const settleCheckMs = 20;

// Well inside the heavy lane's limit, so a host that never settles fails with its rows.
const settleLimitMs = 20_000;
const journalKeySchema = z.object({ toolUseID: z.string(), operation: z.string(), count: z.int() });

const stepSchema = z.discriminatedUnion('kind', [
  z.object({
    kind: z.literal('act'),
    operation: z.string(),
    input: z.unknown(),
    journal: journalKeySchema.optional(),
  }),
  z.object({
    kind: z.literal('answer'),
    questionID: z.string(),
    choice: z.string(),
    journal: journalKeySchema.optional(),
    background: z.boolean().optional(),
  }),
  z.object({ kind: z.literal('settle') }),
  z.object({ kind: z.literal('rows') }),
  z.object({ kind: z.literal('hold') }),
]);

const retrySchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('never') }),
  z.object({ kind: z.literal('repeatable') }),
  z.object({ kind: z.literal('with-key'), windowMs: z.int() }),
]);

const [dataPath = '', serviceURL = '', atText = '0', retryText = '{}', stepsText = '[]'] =
  process.argv.slice(2);

const atMs = Number(atText);
const retryJSON: unknown = JSON.parse(retryText);
const stepsJSON: unknown = JSON.parse(stepsText);

const started = await startJournalHost({
  dataPath,
  serviceURL,
  atMs,
  retry: retrySchema.parse(retryJSON),
  questionLifetimeMs: 60_000,
  onPrepare: (noteID) => {
    printLine({ kind: 'prepared', noteID });
  },
  onNotice: (notice) => {
    printLine({
      kind: 'notice',
      actionID: notice.actionID,
      result: notice.result.kind,
      outcome: notice.result.kind === 'sent' ? notice.result.outcome.kind : null,
    });
  },
  fetch,
});

for (const step of z.array(stepSchema).parse(stepsJSON)) {
  await match(step)
    .with({ kind: 'act' }, async (act) => {
      const journal: JournalKey | undefined = act.journal;

      const result = await started.act(act.operation, act.input, journal);

      printLine({ kind: 'result', result });
    })
    .with({ kind: 'answer' }, async (answer) => {
      const answering = runAnswer(answer);

      if (answer.background !== true) {
        await answering;
      }
    })
    .with({ kind: 'settle' }, () => waitForSettled())
    .with({ kind: 'rows' }, async () => {
      printLine({ kind: 'rows', rows: await readJournalRows(started.store) });
    })
    .with({ kind: 'hold' }, () => new Promise(() => {}))
    .exhaustive();
}

const finalRows = await readJournalRows(started.store);

await started.host.stop();

printLine({ kind: 'rows', rows: finalRows });

// Settled for now once no send runs or is due, and no open question is past its expiry.
async function waitForSettled(): Promise<void> {
  const deadlineMs = Date.now() + settleLimitMs;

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
    if (Date.now() > deadlineMs) {
      throw new Error(
        `the host did not settle within ${settleLimitMs} ms: ${JSON.stringify(rows)}`,
      );
    }

    await Bun.sleep(settleCheckMs);

    rows = await readJournalRows(started.store);
  }
}

function printLine(line: object): void {
  console.log(JSON.stringify(line));
}

interface AnswerStep {
  readonly questionID: string;
  readonly choice: string;
  readonly journal?: JournalKey | undefined;
}

// Answers a question with the description the owner saw, and prints the answer's result.
async function runAnswer(answer: AnswerStep): Promise<void> {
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
