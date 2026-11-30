import { join } from 'node:path';
import { fillCodingVocabulary } from '@heynixie/coding';
import { buildBudgetsJSONSchema } from '@heynixie/policy/budget';
import { buildRulesJSONSchema } from '@heynixie/policy/rules';

// The rules schema lists the contexts that a server lists, so the lists fill before it is built.
fillCodingVocabulary();

const files = [
  ['definitions-rules.schema.json', buildRulesJSONSchema()],
  ['definitions-budgets.schema.json', buildBudgetsJSONSchema()],
] as const;

for (const [name, schema] of files) {
  const path = join(import.meta.dir, '..', '..', '..', 'modules', 'policy', name);

  await Bun.write(path, `${JSON.stringify(schema, null, 2)}\n`);

  process.stdout.write(`wrote ${path}\n`);
}
