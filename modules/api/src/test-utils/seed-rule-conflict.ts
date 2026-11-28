import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { DefinitionsContext, RuleContext } from '@heynixie/definitions';
import { runInForceSeed, writeRuntimeRule } from '@heynixie/definitions';

export interface RuleConflictSeedOptions {
  readonly context: Omit<RuleContext, 'runInForceSeed'>;
  readonly definitions: Pick<DefinitionsContext, 'runSeed' | 'inForceSeed'>;
  readonly root: string;
}

export async function seedRuleConflict(options: RuleConflictSeedOptions) {
  const change = await writeRuntimeRule(
    {
      ...options.context,
      runInForceSeed: () => runInForceSeed(options.definitions.inForceSeed),
    },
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

  await options.definitions.runSeed();

  return change;
}
