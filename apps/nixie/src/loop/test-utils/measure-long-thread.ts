// Times one message on a long conversation, one kept action beside many rules, and the first start that
// rebuilds the actions, on a real SQLite file with a scripted model. No lane runs it; from the repo root:
// bun apps/nixie/src/loop/test-utils/measure-long-thread.ts <folder for the store> [turns] [rules]
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { buildScriptedProvider } from '@heynixie/agent/test-utils';
import { seedRecordedVersion } from '@heynixie/events/test-utils';
import { openSqliteStore } from '@heynixie/store-sqlite';
import { throwHookFailure } from '@heynixie/store-sqlite/test-utils';
import { systemClock } from '@zgeoff/std';
import invariant from 'tiny-invariant';
import { installNixieHost } from '../../start/install-nixie-host.ts';
import { startNixieHost } from '../../start/start-nixie-host.ts';
import { systemIDs } from '../../start/system-ids.ts';
import { buildScriptedModels } from '../../test-utils/build-scripted-models.ts';

const SAMPLES = 20;
const TURNS_PER_SUMMARY = 100;
const MARK_EVERY = 1000;

// Longer than a turn takes, so what waits for its end reads nothing while the turn is counted.
const TURN_WAIT_MS = 3000;
const counts = { reads: 0, writes: 0 };

// Every statement reaches the SQLite worker thread as one posted query message.
const sendToWorker: (this: Worker, message: unknown) => void = Reflect.get(
  Worker.prototype,
  'postMessage',
);

Worker.prototype.postMessage = function postMessage(this: Worker, ...args: [unknown]) {
  const sql = readSQL(args[0]);

  if (sql !== null && /^\s*(?:select|with)\b/iu.test(sql)) {
    counts.reads += 1;
  }

  if (sql !== null && /^\s*(?:insert|update|delete)\b/iu.test(sql)) {
    counts.writes += 1;
  }

  Reflect.apply(sendToWorker, this, args);
};

const parent = process.argv[2] ?? '/var/tmp';
const turns = Number(process.argv[3] ?? '3000');
const rules = Number(process.argv[4] ?? '200');
const folder = mkdtempSync(join(parent, 'nixie-long-thread-'));

try {
  const config = {
    dataPath: join(folder, 'nixie.db'),
    rootKeyPath: join(folder, 'root.key'),
    homeZone: 'UTC',
  };

  writeFileSync(config.rootKeyPath, crypto.getRandomValues(new Uint8Array(32)));

  const deps = { clock: systemClock, ids: systemIDs, log: throwHookFailure };

  const installed = await installNixieHost(config, deps);

  invariant(installed.kind === 'installed', `install refused: ${JSON.stringify(installed)}`);

  const scripted = buildScriptedProvider();

  const startHost = async () => {
    const started = await startNixieHost(config, {
      ...deps,
      model: { ...buildScriptedModels(), harness: () => scripted.provider },
    });

    invariant(started.kind === 'started', `the host did not start: ${JSON.stringify(started)}`);

    return started.nixie;
  };

  type Nixie = Awaited<ReturnType<typeof startHost>>;

  // Posts one message, waits until its turn has ended, and gives the time between the two.
  const runTurn = async (nixie: Nixie, index: number, waitMs = 0) => {
    const isFull = index % TURNS_PER_SUMMARY === TURNS_PER_SUMMARY - 1;

    if (index % TURNS_PER_SUMMARY === 0 && index > 0) {
      scripted.push({ text: 'You asked about the beds, and each one is watered.' });
    }

    scripted.push({
      text: `Bed ${String(index)} is watered.`,
      usage: {
        inputTokens: isFull ? 170_000 : 20_000,
        cacheReadTokens: 0,
        cacheWriteTokens: 0,
        outputTokens: 20,
      },
    });

    const afterSeq = await nixie.host.readHeadSeq();

    const ended = new AbortController();

    counts.reads = 0;
    counts.writes = 0;

    const startedAtMs = Date.now();

    const posted = await nixie.you.act('conversation.post', {
      text: `Is bed ${String(index)} watered?`,
    });

    invariant(posted.kind === 'done', `the post ended ${posted.kind}`);

    await Bun.sleep(waitMs);

    const counted = { ...counts };
    let elapsedMs = 0;

    for await (const event of nixie.you.follow(afterSeq, ended.signal)) {
      if (event.kind === 'agent.turn-ended') {
        elapsedMs = event.atMs - startedAtMs;

        ended.abort();
      }
    }

    return { elapsedMs, ...counted };
  };

  let index = 0;

  const measureTurns = async (nixie: Nixie) => {
    const each: number[] = [];
    const total = { reads: 0, writes: 0 };

    for (let sample = 0; sample < SAMPLES; sample += 1) {
      const turn = await runTurn(nixie, index, TURN_WAIT_MS);

      invariant(turn.elapsedMs < TURN_WAIT_MS, 'a turn outlived the wait that counts its reads');

      each.push(turn.elapsedMs);

      total.reads += turn.reads;
      total.writes += turn.writes;
      index += 1;
    }

    const reads = Math.round(total.reads / SAMPLES);
    const writes = Math.round(total.writes / SAMPLES);

    console.log(
      `after ${String(index - SAMPLES)} turns, one message takes ${describe(each)}, ${String(reads)} reads and ${String(writes)} writes`,
    );
  };

  const measureActs = async (nixie: Nixie, ruleCount: number) => {
    const each: number[] = [];

    for (let sample = 0; sample < SAMPLES * 5; sample += 1) {
      const startedAtMs = performance.now();

      const set = await nixie.you.act('reminders.set', {
        threadID: 'conversation',
        name: 'Ferns',
        note: 'Water the ferns',
        when: { at: 4_000_000_000_000 },
      });

      invariant(set.kind === 'done', `the act ended ${set.kind}`);

      each.push(performance.now() - startedAtMs);
    }

    console.log(`with ${String(ruleCount)} more rules, one kept action takes ${describe(each)}`);
  };

  const nixie = await startHost();

  await measureTurns(nixie);

  while (index < turns) {
    await runTurn(nixie, index);

    index += 1;

    if (index % MARK_EVERY === 0) {
      await measureTurns(nixie);
    }
  }

  await measureActs(nixie, 0);

  for (let rule = 0; rule < rules; rule += 1) {
    const wrote = await nixie.you.act('rules.change', {
      kind: 'write',
      body: {
        name: `ask-${String(rule)}`,
        ruling: 'ask',
        effects: ['memory.remember'],
      },
    });

    invariant(wrote.kind === 'done', `the rule write ended ${wrote.kind}`);

    if ([9, 49, 199].includes(rule)) {
      await measureActs(nixie, rule + 1);
    }
  }

  await nixie.stop({ graceMs: 0 });

  const again = await measureStart('a plain start', startHost);
  const events = await again.host.readHeadSeq();

  await again.stop({ graceMs: 0 });

  const opened = await openSqliteStore(config.dataPath, { log: throwHookFailure });

  invariant(opened.kind === 'opened', `the store did not open: ${opened.kind}`);

  await seedRecordedVersion(opened.store, 'kernel', 1);

  await opened.store.close();

  const rebuilt = await measureStart(
    `a start that rebuilds the kernel's tables from ${String(events)} events`,
    startHost,
  );

  await rebuilt.stop({ graceMs: 0 });

  const loadAverage = await Bun.file('/proc/loadavg').text();

  console.log(`load average: ${loadAverage.trim()}`);
} finally {
  rmSync(folder, { recursive: true, force: true });
}

async function measureStart<Host>(name: string, startHost: () => Promise<Host>): Promise<Host> {
  const startedAtMs = performance.now();

  const started = await startHost();

  const elapsedMs = Math.round(performance.now() - startedAtMs);

  console.log(`${name} takes ${String(elapsedMs)} ms`);

  return started;
}

function readSQL(message: unknown): string | null {
  return typeof message === 'object' &&
    message !== null &&
    'sql' in message &&
    typeof message.sql === 'string'
    ? message.sql
    : null;
}

function describe(each: readonly number[]): string {
  const sorted = each.toSorted((left, right) => left - right);
  const median = sorted[Math.floor((sorted.length - 1) * 0.5)] ?? 0;
  const p90 = sorted[Math.floor((sorted.length - 1) * 0.9)] ?? 0;

  return `${median.toFixed(0)} ms at the median and ${p90.toFixed(0)} ms at p90`;
}
