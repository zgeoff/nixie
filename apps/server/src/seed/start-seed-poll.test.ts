import { expect, onTestFinished, test } from 'bun:test';
import { mkdir, mkdtemp, rename, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createPathSource } from '@heynixie/definitions';
import { buildTestTaskSeed } from '@heynixie/definitions/test-utils';
import { buildTestRunSettings, buildTestTaskRunners } from '@heynixie/tasks/test-utils';
import { waitForCondition } from '@heynixie/testing';
import { createFakeClock } from '@zgeoff/testing/clock';
import { runDefinitionsSeed } from '../definition/run-definitions-seed';
import { createServerContext } from '../server/create-server-context';
import { startInProcessNixie } from '../test-utils/start-in-process-nixie';
import { startTestLog } from '../test-utils/start-test-log';
import { buildStartState } from '../utils/build-start-state';
import type { SeedPollParts } from './start-seed-poll';
import { startSeedPoll } from './start-seed-poll';

async function setupTest() {
  const nixie = await startInProcessNixie();

  return nixie;
}

test('it reports the definitions ready within seconds of a checkout that lands after a restart', async () => {
  const ctx = await setupTest();

  await ctx.waitForLogEvent('ready');

  ctx.signalStop();

  await ctx.exited;

  const definitionsDir = join(ctx.directory, 'definitions');

  await rename(definitionsDir, join(ctx.directory, 'checkout'));

  const again = ctx.startAgain();

  const listening = await again.waitForLogEvent('http.listening');

  await again.waitForLogEvent('ready');

  await rename(join(ctx.directory, 'checkout'), definitionsDir);

  const landedAt = Date.now();

  await waitForCondition(async () => {
    const ready = await fetch(`http://127.0.0.1:${String(listening['port'])}/health/ready`);

    return ready.ok;
  });

  expect(Date.now() - landedAt).toBeLessThan(5000);
});

test('it reports the definitions ready again once the source returns to its last good revision after a reload refused another', async () => {
  const dataDir = await mkdtemp(join(tmpdir(), 'nixie-seed-poll-'));

  onTestFinished(() => rm(dataDir, { recursive: true, force: true }));

  const log = await startTestLog(dataDir);

  onTestFinished(() => log.writer.stop());

  const root = join(dataDir, 'definitions');
  const skill = '---\nname: tide-tables\ndescription: Reads a tide table.\n---\n# Tides\n';

  await mkdir(join(root, 'skills', 'tide-tables'), { recursive: true });
  await writeFile(join(root, 'nixie.yaml'), 'format: 2\n');
  await writeFile(join(root, 'persona.md'), '# Persona\n');
  await writeFile(join(root, 'skills', 'tide-tables', 'SKILL.md'), skill);

  const context = await createServerContext(log.writer, log.deploymentKey, {
    bodyFieldReaders: [],
    runSettings: buildTestRunSettings(),
    taskRunLimits: { turns: 25, dollars: 2 },
    defaultZone: 'Europe/Lisbon',
    features: [],
    runners: buildTestTaskRunners(),
  });

  const clock = createFakeClock({ startMs: 0 });

  const parts: SeedPollParts = {
    context: { ...context.apiContext, clock },
    source: createPathSource({ directory: root }),
    tasks: buildTestTaskSeed(),
    buildPolicy: () => ({ rules: [], tools: [] }),
    inForce: context.inForce,
    state: buildStartState({ isReady: true, reason: null }),
    log: () => {},
    config: { definitions: { probeIntervalMs: 60_000 } },
    cleanup: {
      defer: (stop) => {
        onTestFinished(stop);

        return Promise.resolve();
      },
    },
  };

  await startSeedPoll(parts, { isRefusedAtStart: false });

  clock.advance(60_000);

  await waitForCondition(() => parts.state.read().definitions.isReady);
  await waitForCondition(() => clock.countPending() === 1);
  await writeFile(join(root, 'skills', 'tide-tables', 'SKILL.md'), '# Tides, by port\n');
  await runDefinitionsSeed(parts);

  const refused = parts.inForce.read();
  const afterRefusal = parts.state.read().definitions.isReady;

  await writeFile(join(root, 'skills', 'tide-tables', 'SKILL.md'), skill);

  clock.advance(60_000);

  await waitForCondition(() => parts.state.read().definitions.isReady);

  expect(refused?.persona).toBe('# Persona\n');
  expect(afterRefusal).toBeFalse();
  expect(parts.state.read().definitions).toStrictEqual({ isReady: true, reason: null });
});
