import { expect, mock, test } from 'bun:test';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { createPathSource, runSeed } from '@heynixie/definitions';
import { buildTestTaskSeed } from '@heynixie/definitions/test-utils';
import { startTestServer } from '../test-utils/start-test-server';
import { warnUpgradedRules } from './warn-upgraded-rules';

async function setupTest() {
  const server = await startTestServer();

  const log = mock(() => {});
  const root = join(server.dataDir, 'definitions');

  await mkdir(join(root, 'rules'), { recursive: true });
  await writeFile(join(root, 'nixie.yaml'), 'format: 3\n');
  await writeFile(join(root, 'persona.md'), '# Persona\n');

  return {
    log,
    runSeed: () =>
      runSeed({
        tasks: buildTestTaskSeed(),
        log: server.context.log,
        source: createPathSource({ directory: root }),
        buildPolicy: () => ({ rules: [], tools: [] }),
      }),
    writeRules: (text: string) => writeFile(join(root, 'rules', 'starter.yaml'), text),
    warn: () => warnUpgradedRules({ context: server.context, log }),
  };
}

test('it names each allow rule whose * pattern covers addresses, and the missing install rule', async () => {
  const ctx = await setupTest();

  await ctx.writeRules(
    [
      'allow-all-sends:',
      '  outcome: allow',
      '  effects: [send]',
      "  destinations: ['*']",
      'allow-domain-sends:',
      '  outcome: allow',
      '  effects: [send]',
      "  destinations: ['*@example.org']",
      'allow-sam:',
      '  outcome: allow',
      '  effects: [send]',
      "  destinations: ['sam@example.org']",
    ].join('\n'),
  );

  await ctx.runSeed();
  await ctx.warn();

  expect(ctx.log).toHaveBeenNthCalledWith(
    1,
    'policy.rules_cover_addresses',
    { ruleIDs: 'allow-all-sends, allow-domain-sends', action: expect.any(String) },
    'warn',
  );

  expect(ctx.log).toHaveBeenNthCalledWith(
    2,
    'policy.package_installs_ask',
    { action: expect.any(String) },
    'warn',
  );
});

test('it logs nothing when no rule has a * pattern and a rule allows installs', async () => {
  const ctx = await setupTest();

  await ctx.writeRules(
    [
      'allow-package-installs:',
      '  outcome: allow',
      '  tools: [device.add_package]',
      "  destinations: ['registry.npmjs.org']",
    ].join('\n'),
  );

  await ctx.runSeed();
  await ctx.warn();

  expect(ctx.log).not.toHaveBeenCalled();
});

test('it leaves a rule for sites only out of the address rules, and still names the missing install rule', async () => {
  const ctx = await setupTest();

  await ctx.writeRules(
    [
      'allow-example-pages:',
      '  outcome: allow',
      '  effects: [send]',
      "  destinations: ['https://example.test/*']",
    ].join('\n'),
  );

  await ctx.runSeed();
  await ctx.warn();

  expect(ctx.log).toHaveBeenCalledTimes(1);

  expect(ctx.log).toHaveBeenCalledWith(
    'policy.package_installs_ask',
    { action: expect.any(String) },
    'warn',
  );
});
