import { expect, onTestFinished, test } from 'bun:test';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { startTestWriter } from '@heynixie/log/test-utils';
import { buildToolRegistry } from '@heynixie/tools/registry';
import { testToolTextValues } from '@heynixie/tools/test-utils';
import { createFakeClock } from '@zgeoff/testing/clock';
import { buildSkillTools } from './build-skill-tools';

async function setupTest() {
  const stack = new AsyncDisposableStack();

  onTestFinished(() => stack.disposeAsync());

  const directory = await mkdtemp(join(tmpdir(), 'nixie-skill-tools-'));

  stack.defer(() => rm(directory, { recursive: true, force: true }));

  const writer = await startTestWriter({ dataDir: directory });

  stack.defer(() => writer.stop());

  const deploymentKey = await crypto.subtle.generateKey({ name: 'AES-KW', length: 256 }, false, [
    'wrapKey',
    'unwrapKey',
  ]);

  return { log: { writer, deploymentKey, projections: [] } };
}

test('it builds skill.read, skill.reload, skill.reload_all, and skill.write, which the registry accepts', async () => {
  const ctx = await setupTest();

  const tools = buildSkillTools({
    log: ctx.log,
    clock: createFakeClock({ startMs: 0 }),
    readInForce: () => null,
    runInForceSeed: () => Promise.resolve(),
    refreshDefinitions: () => Promise.resolve(null),
    readSkillList: () => [],
  });

  const registry = buildToolRegistry(tools, testToolTextValues);

  expect(tools.map((tool) => [tool.name, tool.declaration.effects])).toStrictEqual([
    ['skill.read', ['read']],
    ['skill.reload', ['note']],
    ['skill.reload_all', ['note']],
    ['skill.write', ['note']],
  ]);

  expect(registry.findTool('skill.write')).not.toBeNull();
});
