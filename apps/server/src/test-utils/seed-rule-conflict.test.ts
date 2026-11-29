import { expect, onTestFinished, test } from 'bun:test';
import { chmod, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { z } from 'zod';
import { runHostCommand } from './run-host-command';
import { seedRuleConflict } from './seed-rule-conflict';
import { startInProcessNixie } from './start-in-process-nixie';

test('it leaves a conflict on ask-mail for the nixie that starts on the data', async () => {
  const nixie = await startInProcessNixie({
    hasStarterRules: false,
    beforeStart: (files) => seedRuleConflict(files),
  });

  await nixie.waitForLogEvent('ready');

  const listed = await runHostCommand(nixie.configPath, ['rules', 'conflicts']);

  const conflictSchema = z.object({
    ruleID: z.string(),
    nixie: z.object({ sentence: z.string() }),
  });

  const conflicts = z.array(conflictSchema).parse(JSON.parse(listed.stdout));

  expect(conflicts.map((conflict) => [conflict.ruleID, conflict.nixie.sentence])).toStrictEqual([
    ['ask-mail', '**Deny** `mail.send`.'],
  ]);
});

test('it leaves a conflict beside the starter rules that the definitions already hold', async () => {
  const nixie = await startInProcessNixie({ beforeStart: (files) => seedRuleConflict(files) });

  await nixie.waitForLogEvent('ready');

  const listed = await runHostCommand(nixie.configPath, ['rules', 'conflicts']);

  const conflictSchema = z.object({ ruleID: z.string() });
  const conflicts = z.array(conflictSchema).parse(JSON.parse(listed.stdout));

  expect(conflicts.map((conflict) => conflict.ruleID)).toStrictEqual(['ask-mail']);
});

test('it leaves a rules file that the definitions already hold as it was', async () => {
  const shared = 'allow-calendar:\n  outcome: allow\n  tools: [calendar.read]\n';
  let sharedPath = '';

  const nixie = await startInProcessNixie({
    hasStarterRules: false,
    beforeStart: async (files) => {
      const rules = join(dirname(files.configPath), 'definitions', 'rules');

      sharedPath = join(rules, 'mail.yaml');

      await mkdir(rules, { recursive: true });
      await writeFile(sharedPath, shared);
      await seedRuleConflict(files);
    },
  });

  await nixie.waitForLogEvent('ready');

  const held = await readFile(sharedPath, 'utf8');

  expect(held).toBe(shared);
});

test('it fails on a format file it cannot read, and leaves the file as it was', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'rule-conflict-'));

  const formatFile = join(directory, 'definitions', 'nixie.yaml');

  onTestFinished(() => rm(directory, { force: true, recursive: true }));

  await mkdir(join(directory, 'definitions'), { recursive: true });
  await writeFile(formatFile, 'format: 4\n', { mode: 0o200 });

  const seeding = seedRuleConflict({
    configPath: join(directory, 'config.yaml'),
    dataDir: join(directory, 'data'),
    deploymentKey: 'test-key',
  });

  const failure = await seeding.catch((error: unknown) => error);

  expect(failure).toMatchObject({ code: 'EACCES' });

  await chmod(formatFile, 0o600);

  const held = await readFile(formatFile, 'utf8');

  expect(held).toBe('format: 4\n');
});

test('it fails instead of overwriting a rules file of its own name that already exists', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'rule-conflict-'));

  const held = 'ask-mail:\n  outcome: deny\n  tools: [shell.run]\n';

  onTestFinished(() => rm(directory, { force: true, recursive: true }));

  await mkdir(join(directory, 'definitions', 'rules'), { recursive: true });
  await writeFile(join(directory, 'definitions', 'rules', 'ask-mail.yaml'), held);

  const seeding = seedRuleConflict({
    configPath: join(directory, 'config.yaml'),
    dataDir: join(directory, 'data'),
    deploymentKey: 'test-key',
  });

  const failure = await seeding.catch((error: unknown) => error);

  expect(failure).toMatchObject({ code: 'EEXIST' });

  const after = await readFile(join(directory, 'definitions', 'rules', 'ask-mail.yaml'), 'utf8');

  expect(after).toBe(held);
});
