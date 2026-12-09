import type { Definitions, Log, LogRecord, RecordInput } from '@heynixie/log/records';
import { writeRecords } from '@heynixie/log/records';
import invariant from 'tiny-invariant';
import { workerGatewayChargedCodec } from '../worker-records/worker-gateway-charged-codec';
import { workerRunEndedCodec } from '../worker-records/worker-run-ended-codec';
import { workerRunStartedCodec } from '../worker-records/worker-run-started-codec';
import { workerTurnEndedCodec } from '../worker-records/worker-turn-ended-codec';

export interface SeedWorkerRunDeps {
  readonly log: Log;
  readonly definitions: () => Definitions;
}

export interface SeededWorkerRun {
  readonly thread: string;

  // the task run that called the worker, absent for a call from the conversation
  readonly taskRunID?: string;

  // the model's answer, which the turn record keeps as its erasable text
  readonly text: string;

  readonly turnDollars: number;

  // the gateway's count past the turn's own price, which only a gateway-priced worker charged
  readonly gatewayDollars?: number;

  // the detail of a failed worker run, which the end record keeps as its erasable field
  readonly failure?: string;
}

export interface WorkerRunRecords {
  readonly workerRunID: string;

  // the worker.run call that the worker run answered
  readonly callID: string;
  readonly started: LogRecord;
  readonly turnEnded: LogRecord;
  readonly gatewayCharged: LogRecord | null;
  readonly ended: LogRecord;
}

// Leaves the records of one finished worker run of one turn, as a release with workers wrote them
// for a worker.run call. nixie now writes none of them, so the seed writes them directly.
export async function seedWorkerRun(
  deps: SeedWorkerRunDeps,
  run: SeededWorkerRun,
): Promise<WorkerRunRecords> {
  const workerRunID = crypto.randomUUID();
  const callID = crypto.randomUUID();
  const definitions = deps.definitions();
  const taskRun = run.taskRunID === undefined ? {} : { taskRunID: run.taskRunID };
  const names = { model: 'claude-test-worker', profile: 'worker-direct' };
  const gatewayDollars = run.gatewayDollars ?? 0;

  const gatewayCharged: readonly RecordInput[] =
    run.gatewayDollars === undefined
      ? []
      : [
          {
            kind: workerGatewayChargedCodec.kind,
            definitions,
            thread: run.thread,
            payload: workerGatewayChargedCodec.encode({
              workerRunID,
              callID,
              ...taskRun,
              dollars: run.gatewayDollars,
            }),
          },
        ];

  const written = await writeRecords(deps.log, [
    {
      kind: workerRunStartedCodec.kind,
      definitions,
      thread: run.thread,
      payload: workerRunStartedCodec.encode({
        workerRunID,
        shortID: 'w7k2m9qa4x',
        callID,
        stepRunID: `${run.thread}@1`,
        ...taskRun,
        ...names,
        tools: ['web.fetch'],
        limits: { minutes: 10, turns: 25, tokens: 2_000_000, dollars: 2 },
        isTaskLimit: false,
      }),
    },
    {
      kind: workerTurnEndedCodec.kind,
      definitions,
      thread: run.thread,
      contentSource: 'untrusted',
      payload: workerTurnEndedCodec.encode({
        workerRunID,
        callID,
        ...taskRun,
        ...names,
        turn: 1,
        inputTokens: 1200,
        outputTokens: 300,
        cacheReadTokens: 0,
        cacheWriteTokens: 0,
        dollars: run.turnDollars,
      }),
      erasable: { text: run.text },
    },
    ...gatewayCharged,
    {
      kind: workerRunEndedCodec.kind,
      definitions,
      thread: run.thread,
      payload: workerRunEndedCodec.encode({
        workerRunID,
        callID,
        ...taskRun,
        ...names,
        outcome: run.failure === undefined ? 'answered' : 'model_failed',
        used: { minutes: 1, turns: 1, tokens: 1500, dollars: run.turnDollars + gatewayDollars },
      }),
      ...(run.failure === undefined ? {} : { erasable: { detail: run.failure } }),
    },
  ]);

  const [started, turnEnded] = written;
  const ended = written.at(-1);

  invariant(started && turnEnded && ended, 'the log wrote the records of the worker run');

  return {
    workerRunID,
    callID,
    started,
    turnEnded,
    gatewayCharged: run.gatewayDollars === undefined ? null : (written[2] ?? null),
    ended,
  };
}
