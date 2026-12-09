import type { Transaction } from 'kysely';
import { sql } from 'kysely';
import { z } from 'zod';
import { readQueryRows } from '../read-query-rows';

// A removed record that may have charged a task run. A worker run's start and end charge nothing,
// and still mark their task run as one to rewrite.
export interface RemovedCharge {
  readonly sequence: number;
  readonly thread: string | null;
  readonly task_run_id: string | null;
  readonly dollars: number | null;
}

export interface TaskRunSpendFacts {
  readonly charges: readonly RemovedCharge[];

  // the task runs that lost a meter read
  readonly readRunIDs: ReadonlySet<string>;
}

// Sets the dollars of each task run that a removed charge or a removed meter read touched to what
// its kept records hold: its ledger row, the ledger's changes, the reads of a task run metered by
// its records, and the saved end of the task run with each copy of it. Runs after the removal.
export async function rewriteTaskRunSpend(
  tx: Transaction<unknown>,
  facts: TaskRunSpendFacts,
): Promise<void> {
  const charges = await readRunCharges(tx, facts.charges);

  const taskRunIDs = [...new Set([...charges.keys(), ...facts.readRunIDs])];

  await rewriteRecordsMeterReads(tx, charges);

  const runDollars = await rewriteTaskRunRows(tx, taskRunIDs, facts.readRunIDs, charges);

  await rewriteTaskRunEnds(tx, runDollars);
}

interface WorkerCharge {
  readonly sequence: number;
  readonly dollars: number;
}

// A record belongs to the task run its payload names, or else to the newest task run of its thread
// that was open at its sequence.
async function readRunCharges(
  tx: Transaction<unknown>,
  removed: readonly RemovedCharge[],
): Promise<Map<string, WorkerCharge[]>> {
  const charges = new Map<string, WorkerCharge[]>();

  for (const record of removed) {
    const threadRunID = record.task_run_id === null ? await readThreadRun(tx, record) : null;
    const runID = record.task_run_id ?? threadRunID;

    if (runID !== null) {
      charges.set(runID, [
        ...(charges.get(runID) ?? []),
        { sequence: record.sequence, dollars: record.dollars ?? 0 },
      ]);
    }
  }

  return charges;
}

async function readThreadRun(
  tx: Transaction<unknown>,
  record: RemovedCharge,
): Promise<string | null> {
  if (record.thread === null) {
    return null;
  }

  const [row] = await readQueryRows(
    sql`select run_id from task_runs
      where task_id = ${record.thread} and opened_sequence <= ${record.sequence}
        and (ended_sequence is null or ended_sequence >= ${record.sequence})
      order by opened_sequence desc
      limit 1`,
    tx,
    z.object({ run_id: z.string() }),
  );

  return row?.run_id ?? null;
}

const readCountSchema = z.object({ sequence: z.number(), count_micros: z.number() });

// A task run metered by its records carries a running tally in its reads, and a worker run's
// charges went into that tally, so each read loses the worker dollars charged before it.
async function rewriteRecordsMeterReads(
  tx: Transaction<unknown>,
  charges: ReadonlyMap<string, readonly WorkerCharge[]>,
): Promise<void> {
  for (const [taskRunID, runCharges] of charges) {
    const [opened] = await readQueryRows(
      sql`select json_extract(opened, '$.meter') as meter from task_runs where run_id = ${taskRunID}`,
      tx,
      z.object({ meter: z.string().nullable() }),
    );

    if (opened?.meter !== 'records') {
      continue;
    }

    const reads = await readQueryRows(
      sql`select sequence, json_extract(payload, '$.countMicros') as count_micros
        from records
        where kind = 'task.meter_read' and json_extract(payload, '$.taskRunID') = ${taskRunID}`,
      tx,
      readCountSchema,
    );

    for (const read of reads) {
      const earlier = runCharges.filter((charge) => charge.sequence < read.sequence);
      const workerMicros = toMicrosUp(buildChargeDollars(earlier));
      const countMicros = Math.max(0, read.count_micros - workerMicros);

      if (workerMicros > 0) {
        await sql`update records set payload = json_set(payload, '$.countMicros', ${countMicros})
          where sequence = ${read.sequence}`.execute(tx);
      }
    }
  }
}

// The ledger's rounding of dollars to whole micros, which libs/db cannot import.
function toMicrosUp(dollars: number): number {
  return Math.ceil(Number((dollars * 1_000_000).toFixed(3)));
}

function buildChargeDollars(charges: readonly WorkerCharge[]): number {
  return charges.reduce((sum, charge) => sum + charge.dollars, 0);
}

const readRowSchema = z.object({
  sequence: z.number(),
  sandbox: z.string(),
  reason: z.string(),
  count_micros: z.number(),
});

// A task run's row holds the dollars of its reads alone, and each read's change holds the dollars
// of the reads up to it. A task run with no read had its row set by its end, from dollars that
// counted its worker runs' charges, so its row loses them. Returns each task run's dollars.
async function rewriteTaskRunRows(
  tx: Transaction<unknown>,
  taskRunIDs: readonly string[],
  readRunIDs: ReadonlySet<string>,
  charges: ReadonlyMap<string, readonly WorkerCharge[]>,
): Promise<Map<string, number>> {
  const runDollars = new Map<string, number>();

  for (const taskRunID of taskRunIDs) {
    const ledgerKey = `task_run:${taskRunID}|micros:USD|none|`;

    const reads = await readQueryRows(
      sql`select sequence,
          json_extract(payload, '$.sandbox') as sandbox,
          json_extract(payload, '$.reason') as reason,
          json_extract(payload, '$.countMicros') as count_micros
        from records
        where kind = 'task.meter_read' and json_extract(payload, '$.taskRunID') = ${taskRunID}
        order by sequence`,
      tx,
      readRowSchema,
    );

    if (reads.length === 0 && !readRunIDs.has(taskRunID)) {
      const end = await readEndDollars(tx, taskRunID, charges.get(taskRunID) ?? []);

      if (end !== null) {
        const micros = toMicrosUp(end.dollars);

        runDollars.set(taskRunID, end.dollars);

        await writeLedgerAmount(tx, ledgerKey, micros, (sequence) =>
          sequence === end.sequence ? micros : null,
        );
      }

      continue;
    }

    const micros = pickReadMicros(reads, Infinity);

    const readSequences = new Set(reads.map((read) => read.sequence));

    runDollars.set(taskRunID, micros / 1_000_000);

    await writeLedgerAmount(tx, ledgerKey, micros, (sequence) =>
      readSequences.has(sequence) ? pickReadMicros(reads, sequence) : null,
    );
  }

  return runDollars;
}

const endSchema = z.object({ sequence: z.number(), dollars: z.number() });

// The dollars the end of a task run with no read saved, less its worker runs' charges.
async function readEndDollars(
  tx: Transaction<unknown>,
  taskRunID: string,
  charges: readonly WorkerCharge[],
): Promise<z.output<typeof endSchema> | null> {
  const [end] = await readQueryRows(
    sql`select sequence, json_extract(payload, '$.used.dollars') as dollars
      from records
      where kind = 'task.run_ended' and json_extract(payload, '$.runID') = ${taskRunID}`,
    tx,
    endSchema,
  );

  if (end === undefined) {
    return null;
  }

  // The rounding to 9 decimals drops the float noise of the subtraction.
  const dollars = Math.max(0, Number((end.dollars - buildChargeDollars(charges)).toFixed(9)));

  return { sequence: end.sequence, dollars };
}

const changeSchema = z.object({ sequence: z.number(), row: z.string() });

// A parse with named keys moves them ahead of the others, which would reorder a stored row.
const rowSchema = z.record(z.string(), z.unknown());

// Sets a task run's row, when it has one, and the row of each of its changes that the picked amount
// names.
async function writeLedgerAmount(
  tx: Transaction<unknown>,
  ledgerKey: string,
  amount: number,
  pickChangeAmount: (sequence: number) => number | null,
): Promise<void> {
  await sql`update spend_ledger set amount = ${amount} where ledger_key = ${ledgerKey}`.execute(tx);

  const changes = await readQueryRows(
    sql`select sequence, row from projection_changes
      where projection = 'spend_ledger' and row_key = ${ledgerKey} and row is not null`,
    tx,
    changeSchema,
  );

  for (const change of changes) {
    const changeAmount = pickChangeAmount(change.sequence);

    if (changeAmount !== null) {
      const row = rowSchema.parse(JSON.parse(change.row));
      const text = JSON.stringify({ ...row, amount: changeAmount });

      await sql`update projection_changes set row = ${text}
        where sequence = ${change.sequence} and projection = 'spend_ledger'
          and row_key = ${ledgerKey}`.execute(tx);
    }
  }
}

type TaskRunRead = z.output<typeof readRowSchema>;

// Per sandbox, the highest count less the count of its run_start read when that is its first read,
// summed over the reads up to the sequence.
function pickReadMicros(reads: readonly TaskRunRead[], throughSequence: number): number {
  const sandboxes = new Map<string, { baseMicros: number; lastMicros: number }>();

  for (const read of reads.filter((entry) => entry.sequence <= throughSequence)) {
    const held = sandboxes.get(read.sandbox);

    if (held === undefined) {
      const baseMicros = read.reason === 'run_start' ? read.count_micros : 0;

      sandboxes.set(read.sandbox, { baseMicros, lastMicros: read.count_micros });
    } else {
      held.lastMicros = Math.max(held.lastMicros, read.count_micros);
    }
  }

  let micros = 0;

  for (const held of sandboxes.values()) {
    micros += Math.max(0, held.lastMicros - held.baseMicros);
  }

  return micros;
}

const endPayloadSchema = z.object({ sequence: z.number(), payload: z.string() });

// The end of a task run saved its dollars, and the task runs projection copied that end into its
// row and into each change from the end on, so each copy takes the dollars the ledger now holds.
async function rewriteTaskRunEnds(
  tx: Transaction<unknown>,
  runDollars: ReadonlyMap<string, number>,
): Promise<void> {
  for (const [taskRunID, dollars] of runDollars) {
    await sql`update records set payload = json_set(payload, '$.used.dollars', ${dollars})
      where kind = 'task.run_ended' and json_extract(payload, '$.runID') = ${taskRunID}`.execute(
      tx,
    );

    const [end] = await readQueryRows(
      sql`select sequence, payload from records
        where kind = 'task.run_ended' and json_extract(payload, '$.runID') = ${taskRunID}`,
      tx,
      endPayloadSchema,
    );

    if (end === undefined) {
      continue;
    }

    await sql`update task_runs set ended = ${end.payload} where run_id = ${taskRunID}`.execute(tx);

    await sql`update projection_changes set row = json_set(row, '$.ended', ${end.payload})
      where projection = 'task_runs' and row_key = ${taskRunID} and sequence >= ${end.sequence}
        and row is not null`.execute(tx);
  }
}
