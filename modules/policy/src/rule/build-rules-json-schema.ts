import { z } from 'zod';
import { ruleContextSchema, ruleContexts } from './rule-contexts';
import { rulesFileSchema } from './rules-file-schema';

// The contexts in the schema are the ones that the server has listed at the moment of the call.
export function buildRulesJSONSchema(): Record<string, unknown> {
  const schema = z.toJSONSchema(rulesFileSchema, {
    io: 'input',
    target: 'draft-2020-12',
    override: (context) => {
      if (context.zodSchema === ruleContextSchema) {
        context.jsonSchema.enum = [...ruleContexts.list()];
      }
    },
  });

  return {
    ...schema,
    title: 'nixie rules file',
    description:
      'A YAML file under rules/ in the definitions, which maps each rule ID to its rule. An ID names one rule across every file.',
  };
}
