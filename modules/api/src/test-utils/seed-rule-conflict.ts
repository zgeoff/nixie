import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { RuleContext } from '@heynixie/definitions';
import { createPathSource, runInForceSeed, runSeed, writeRuntimeRule } from '@heynixie/definitions';
import { buildTestTaskSeed } from '@heynixie/definitions/test-utils';

export interface RuleConflictSeedOptions {
  readonly context: Omit<RuleContext, 'runInForceSeed'>;
  readonly root: string;
}

// Puts a runtime change on the rule `allow-mail`, then has the repo's `rules/mail.yaml` change the
// same rule, so the next seed lists a conflict on it.
export async function seedRuleConflict(options: RuleConflictSeedOptions) {
  const log = options.context.log;

  const change = await writeRuntimeRule(
    { ...options.context, runInForceSeed: () => runInForceSeed({ log, buildPolicy }) },
    {
      ruleID: 'allow-mail',
      rule: { outcome: 'allow', tools: ['mail.send'], destinations: ['harbour@example.org'] },
      changedBy: 'owner',
      reason: 'Only the harbour.',
    },
  );

  await writeFile(
    join(options.root, 'rules', 'mail.yaml'),
    [
      'allow-mail:',
      '  outcome: allow',
      '  tools: [mail.send]',
      '  destinations: [marina@example.org]',
      '',
    ].join('\n'),
  );

  await runSeed({
    tasks: buildTestTaskSeed(),
    log,
    source: createPathSource({ directory: options.root }),
    buildPolicy,
  });

  return change;
}

function buildPolicy() {
  return { rules: [], tools: [] };
}
