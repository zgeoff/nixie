import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { systemClock } from '@heynixie/clock';
import { createPathSource, runInForceSeed, runSeed, writeRuntimeRule } from '@heynixie/definitions';
import { buildTestTaskSeed } from '@heynixie/definitions/test-utils';
import { startDataLog } from './start-data-log';
import type { BootFiles } from './write-boot-files';

const conflictFile = 'ask-mail.yaml';

// The rule `ask-mail` holds a runtime change, and the definitions then change the same rule, so the
// next seed lists a conflict on it. No nixie may hold the data's writer lock. Definitions that
// already exist keep their format and the rules of their other files.
export async function seedRuleConflict(
  nixie: Pick<BootFiles, 'configPath' | 'dataDir' | 'deploymentKey'>,
): Promise<void> {
  const definitions = join(dirname(nixie.configPath), 'definitions');

  await mkdir(join(definitions, 'rules'), { recursive: true });

  // the rules need format 3, and a later format keeps what it holds
  const formatFile = join(definitions, 'nixie.yaml');

  const held = await readFile(formatFile, 'utf8').catch((error: unknown) => {
    if (isMissingFileError(error)) {
      return '';
    }

    throw error;
  });

  const heldFormat = Number(/^format: (?<format>\d+)/mu.exec(held)?.groups?.['format'] ?? 0);

  if (heldFormat < 3) {
    await writeFile(formatFile, 'format: 3\n');
  }

  await writeFile(
    join(definitions, 'rules', conflictFile),
    'ask-mail:\n  outcome: ask\n  tools: [mail.send]\n',
    { flag: 'wx' },
  );

  const testLog = await startDataLog({
    dataDir: nixie.dataDir,
    deploymentKey: nixie.deploymentKey,
    clock: systemClock,
  });

  try {
    const log = testLog.context.log;

    await runSeed({
      tasks: buildTestTaskSeed(),
      log,
      source: createPathSource({ directory: definitions }),
      buildPolicy,
    });

    await writeRuntimeRule(
      {
        log,
        clock: systemClock,
        definitions: testLog.context.definitions,
        runInForceSeed: () => runInForceSeed({ log, buildPolicy }),
      },
      {
        ruleID: 'ask-mail',
        rule: { outcome: 'deny', tools: ['mail.send'] },
        changedBy: 'owner',
        reason: 'No mail this week.',
      },
    );
  } finally {
    await testLog.writer.stop();
  }

  await writeFile(
    join(definitions, 'rules', conflictFile),
    'ask-mail:\n  outcome: ask\n  tools: [mail.reply, mail.send]\n',
  );
}

function isMissingFileError(error: unknown): boolean {
  return error instanceof Error && 'code' in error && error.code === 'ENOENT';
}

function buildPolicy() {
  return { rules: [], tools: [] };
}
