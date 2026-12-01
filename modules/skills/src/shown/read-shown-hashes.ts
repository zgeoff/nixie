import type { LogTables } from '@heynixie/log/records';
import { parseJSONObject } from '@heynixie/log/records';
import { modelTurnEndedCodec } from '@heynixie/models';
import { taskStepStartedCodec } from '@heynixie/tasks/runner';
import { taskStepCommittedCodec } from '@heynixie/tasks/task';
import type { Kysely } from 'kysely';
import { match } from 'ts-pattern';
import type { ShownMark, StepRecord } from './collect-shown-hashes';
import { collectShownHashes } from './collect-shown-hashes';
import type { ShownContext } from './find-shown-context';
import type { SkillShownTables } from './skill-shown-tables';

// The skill versions that the context's model still holds, by their hashes.
export async function readShownHashes(
  db: Kysely<unknown>,
  context: ShownContext,
): Promise<ReadonlySet<string>> {
  const rows = await db
    .$extendTables<SkillShownTables>()
    .selectFrom('skill_shown')
    .select(['skill_hash', 'step_key', 'generation', 'result_sequence'])
    .where('context_key', '=', context.contextKey)
    .execute();

  if (rows.length === 0) {
    return new Set();
  }

  const marks: ShownMark[] = rows.map((row) => ({
    skillHash: row.skill_hash,
    step:
      row.step_key === null || row.generation === null
        ? null
        : { stepKey: row.step_key, generation: row.generation },
    resultSequence: row.result_sequence,
  }));

  const records = await readStepRecords(
    db,
    context.thread,
    Math.min(...marks.map((mark) => mark.resultSequence)),
  );

  return collectShownHashes(marks, records, context.step);
}

// Every attempt that wrote a mark, and every rerun of it, started after the thread's newest commit
// below the oldest mark, so the records from that commit on hold each start the rule reads.
async function readStepRecords(
  db: Kysely<unknown>,
  thread: string,
  oldestMarkSequence: number,
): Promise<readonly StepRecord[]> {
  const logDB = db.$extendTables<LogTables>();

  const bound = await logDB
    .selectFrom('records')
    .select((query) => query.fn.max('sequence').as('sequence'))
    .where('thread', '=', thread)
    .where('kind', '=', taskStepCommittedCodec.kind)
    .where('sequence', '<', oldestMarkSequence)
    .executeTakeFirst();

  const rows = await logDB
    .selectFrom('records')
    .select(['sequence', 'kind', 'step_key', 'payload'])
    .where('thread', '=', thread)
    .where('sequence', '>', bound?.sequence ?? 0)
    .where('kind', 'in', [
      taskStepStartedCodec.kind,
      taskStepCommittedCodec.kind,
      modelTurnEndedCodec.kind,
    ])
    .orderBy('sequence')
    .execute();

  return rows.flatMap((row): readonly StepRecord[] =>
    match(row.kind)
      .with(taskStepStartedCodec.kind, () => {
        const started = taskStepStartedCodec.decode(parseJSONObject(row.payload));

        return [
          {
            kind: 'started' as const,
            stepKey: started.stepKey,
            generation: started.generation,
            sequence: row.sequence,
          },
        ];
      })
      .with(taskStepCommittedCodec.kind, () =>
        row.step_key === null
          ? []
          : [{ kind: 'committed' as const, stepKey: row.step_key, sequence: row.sequence }],
      )
      .otherwise(() => [{ kind: 'turn_ended' as const, sequence: row.sequence }]),
  );
}
