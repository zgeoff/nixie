// Keeps 200 reminders.set actions through the standard distribution on a real SQLite file, with a
// scripted model so the thread and task loops run. No lane runs it; from the repo root, run
// bun apps/nixie/src/reminders/test-utils/measure-write-cost.ts <folder for the store> [count]
import { AsyncLocalStorage } from 'node:async_hooks';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { buildScriptedProvider } from '@heynixie/agent/test-utils';
import { throwHookFailure } from '@heynixie/store-sqlite/test-utils';
import { systemClock } from '@zgeoff/std';
import type { Clock } from '@zgeoff/std';
import invariant from 'tiny-invariant';
import { installNixieHost } from '../../start/install-nixie-host.ts';
import { startNixieHost } from '../../start/start-nixie-host.ts';
import { systemIDs } from '../../start/system-ids.ts';

const WARM_UP_ACTS = 5;

// Far enough ahead that no reminder comes due while the script runs.
const DUE_AT_MS = 4_000_000_000_000;

const inAct = new AsyncLocalStorage<true>();

const counts = { statementsInActs: 0, statementsOutside: 0, workerRounds: 0, isCounting: false };

// Every statement reaches the SQLite worker thread as one posted query message.
const sendToWorker: (this: Worker, message: unknown) => void = Reflect.get(
  Worker.prototype,
  'postMessage',
);

Worker.prototype.postMessage = function postMessage(this: Worker, ...args: [unknown]) {
  const [message] = args;

  if (counts.isCounting && isQuery(message)) {
    if (inAct.getStore() === true) {
      counts.statementsInActs += 1;
    } else {
      counts.statementsOutside += 1;
    }
  }

  Reflect.apply(sendToWorker, this, args);
};

// Each worker round ends in one sleep on the clock, until its next wake.
const clock: Clock = {
  ...systemClock,
  sleep: (delayMs, signal) => {
    if (counts.isCounting && inAct.getStore() !== true) {
      counts.workerRounds += 1;
    }

    return systemClock.sleep(delayMs, signal);
  },
};

const parent = process.argv[2] ?? '/tmp';
const count = Number(process.argv[3] ?? '200');
const folder = mkdtempSync(join(parent, 'nixie-write-cost-'));

try {
  const config = {
    dataPath: join(folder, 'nixie.db'),
    rootKeyPath: join(folder, 'root.key'),
    zone: 'UTC',
  };

  writeFileSync(config.rootKeyPath, crypto.getRandomValues(new Uint8Array(32)));

  const deps = { clock, ids: systemIDs, log: throwHookFailure };

  const installed = await installNixieHost(config, deps);

  invariant(installed.kind === 'installed', `install refused: ${JSON.stringify(installed)}`);

  const scripted = buildScriptedProvider();

  const started = await startNixieHost(config, {
    ...deps,
    model: {
      bootstrap: {
        profile: {
          api: 'anthropic-messages',
          model: 'orchard-large',
          baseURL: 'https://models.orchard.test/v1',
          credential: { kind: 'api_key' },
          effort: 'medium',
          cacheLifetime: 'short',
        },
        contextWindow: 200_000,
      },
      send: () => Promise.reject(new Error('the scripted model sends nothing')),
      harness: () => scripted.provider,
    },
  });

  invariant(started.kind === 'started', `the host did not start: ${JSON.stringify(started)}`);

  const setReminder = async () => {
    const result = await inAct.run(true, () =>
      started.nixie.you.act('reminders.set', { text: 'Water the ferns', dueAtMs: DUE_AT_MS }),
    );

    invariant(result.kind === 'done', `the act ended ${result.kind}`);
  };

  for (let index = 0; index < WARM_UP_ACTS; index += 1) {
    await setReminder();
  }

  await Bun.sleep(200);

  counts.isCounting = true;

  const each: number[] = [];
  const startedAtMs = performance.now();

  for (let index = 0; index < count; index += 1) {
    const actStartedAtMs = performance.now();

    await setReminder();

    each.push(performance.now() - actStartedAtMs);
  }

  const totalMs = performance.now() - startedAtMs;

  // Lets the workers that the last commits woke finish their rounds.
  await Bun.sleep(500);

  counts.isCounting = false;

  await started.nixie.stop({ graceMs: 0 });

  const sorted = each.toSorted((left, right) => left - right);
  const pickPercentile = (share: number) => round(sorted[Math.floor((sorted.length - 1) * share)]);

  const loadAverage = await readLoadAverage();

  console.log(
    [
      `${count} acts in ${Math.round(totalMs)} ms`,
      `per act: mean ${round(totalMs / count)} ms, median ${pickPercentile(0.5)}, p90 ${pickPercentile(0.9)}, max ${pickPercentile(1)}`,
      `statements per act: ${round(counts.statementsInActs / count)} in the act, ${round(counts.statementsOutside / count)} in woken workers`,
      `worker rounds per act: ${round(counts.workerRounds / count)}`,
      `load average: ${loadAverage.join(' ')}`,
    ].join('\n'),
  );
} finally {
  rmSync(folder, { recursive: true, force: true });
}

function isQuery(message: unknown): boolean {
  return (
    typeof message === 'object' && message !== null && 'kind' in message && message.kind === 'query'
  );
}

function round(value: number | undefined): number {
  return Math.round((value ?? 0) * 100) / 100;
}

async function readLoadAverage(): Promise<readonly string[]> {
  const text = await Bun.file('/proc/loadavg').text();

  return text.split(' ').slice(0, 3);
}
