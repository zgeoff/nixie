import type { EnvelopeRecord } from '@heynixie/log/records';
import type { Transaction } from 'kysely';
import { sql } from 'kysely';
import { z } from 'zod';
import type { BudgetsTables } from '../types';
import type { MeterRead } from './pick-task-run-micros';
import { pickTaskRunMicros } from './pick-task-run-micros';
import { splitLedgerKey } from './split-ledger-key';
import { toMicrosUp } from './to-micros-up';

const taskRunEndedKind = 'task.run_ended';
const taskMeterReadKind = 'task.meter_read';

// Only the fields the ledger reads. The kinds belong to the tasks module, which depends on this one,
// so the ledger parses their payloads for itself.
const taskRunEndedSchema = z.object({
  runID: z.string(),
  used: z.object({ dollars: z.number() }),
});

const taskMeterReadSchema = z.object({ taskRunID: z.string() });

// A record sets a task run's row and never adds to it: a meter read sets it, and so does the end of a
// task run that has no meter read. Returns the keys that it set.
export async function foldRunSpend(
  tx: Transaction<unknown>,
  record: EnvelopeRecord,
): Promise<readonly string[]> {
  // the registry here lacks these kinds, so the comparison reads the kind as plain text
  const kind: string = record.kind;

  if (kind === taskMeterReadKind) {
    const read = taskMeterReadSchema.parse(record.payload);

    const micros = await readTaskRunMicros(tx, record, read.taskRunID);

    return [await setRow(tx, `task_run:${read.taskRunID}`, 'micros:USD', micros)];
  }

  if (kind === taskRunEndedKind) {
    const ended = taskRunEndedSchema.parse(record.payload);

    const isMetered = await probeRunIsMetered(tx, record, ended.runID);

    if (isMetered) {
      return [];
    }

    return [
      await setRow(tx, `task_run:${ended.runID}`, 'micros:USD', toMicrosUp(ended.used.dollars)),
    ];
  }

  return [];
}

const meterReadRowSchema = z.object({
  sandbox: z.string(),
  reason: z.string(),
  countMicros: z.number(),
});

// The reads of the task run up to this record, so a rebuild that folds each record in order
// reproduces every row.
async function readTaskRunMicros(
  tx: Transaction<unknown>,
  record: EnvelopeRecord,
  taskRunID: string,
): Promise<number> {
  const reads = await sql`select
      json_extract(payload, '$.sandbox') as sandbox,
      json_extract(payload, '$.reason') as reason,
      json_extract(payload, '$.countMicros') as countMicros
    from records
    where thread = ${record.thread}
      and kind = ${taskMeterReadKind}
      and json_extract(payload, '$.taskRunID') = ${taskRunID}
      and sequence <= ${record.sequence}
    order by sequence`.execute(tx);

  const parsed: readonly MeterRead[] = reads.rows.map((row) => meterReadRowSchema.parse(row));

  return pickTaskRunMicros(parsed);
}

async function setRow(
  tx: Transaction<unknown>,
  counter: string,
  unit: string,
  amount: number,
): Promise<string> {
  const ledgerKey = [counter, unit, 'none', ''].join('|');
  const parts = splitLedgerKey(ledgerKey);

  await tx
    .$extendTables<BudgetsTables>()
    .insertInto('spend_ledger')
    .values({
      ledger_key: ledgerKey,
      counter: parts.counter,
      unit: parts.unit,
      period_kind: parts.kind,
      period_start: parts.start,
      amount,
    })
    .onConflict((conflict) => conflict.column('ledger_key').doUpdateSet({ amount }))
    .execute();

  return ledgerKey;
}

// A task run that began with a meter, or that has a meter read before its end, has its row set by
// its reads, so its end sets none.
async function probeRunIsMetered(
  tx: Transaction<unknown>,
  record: EnvelopeRecord,
  runID: string,
): Promise<boolean> {
  const opened = await sql`select json_extract(payload, '$.meter') as meter
    from records
    where thread = ${record.thread}
      and kind = 'task.run_opened'
      and json_extract(payload, '$.runID') = ${runID}`.execute(tx);

  const row = z.object({ meter: z.string().nullable() }).safeParse(opened.rows[0]);

  if (row.success && typeof row.data.meter === 'string') {
    return true;
  }

  const reads = await sql`select 1 as found
    from records
    where thread = ${record.thread}
      and kind = ${taskMeterReadKind}
      and json_extract(payload, '$.taskRunID') = ${runID}
    limit 1`.execute(tx);

  return reads.rows.length > 0;
}
