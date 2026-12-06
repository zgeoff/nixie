import type { z } from 'zod';
import { buildZodErrorText } from '../schema/build-zod-error-text';
import { collectSchemaNames } from '../schema/collect-schema-names';
import { deriveJSONSchema } from '../schema/derive-json-schema';
import type { ToolOutcome, ToolSchema } from '../types';

// The error outcome for an input that the schema refused with these issues, in the words that the
// model reads. A call that the registry checked first never reaches it, so only a caller of `run`
// that skips the registry sees it.
export function buildInvalidInputOutcome(
  schema: ToolSchema,
  issues: readonly z.core.$ZodIssue[],
  input: unknown,
): ToolOutcome {
  const jsonSchema = deriveJSONSchema(schema, 'input');

  return {
    status: 'error',
    message: buildZodErrorText(issues, {
      value: input,
      schema: jsonSchema,
      names: collectSchemaNames(jsonSchema),
    }),
  };
}
