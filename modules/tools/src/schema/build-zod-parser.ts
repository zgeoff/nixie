import type { z } from 'zod';
import type { JsonSchema, SchemaCheck } from '../types';
import { buildZodErrorText } from './build-zod-error-text';
import { collectSchemaNames } from './collect-schema-names';

// Checks a value with a parse of a Zod schema, and says what is wrong in the words of the JSON
// Schema checker. `jsonSchema` is the schema's derivation, which names the keys that the text may
// show.
export function buildZodParser(
  parse: (value: unknown) => z.ZodSafeParseResult<unknown>,
  jsonSchema: JsonSchema,
): (value: unknown) => SchemaCheck {
  const names = collectSchemaNames(jsonSchema);

  return (value) => {
    const parsed = parse(value);

    return parsed.success
      ? { isValid: true }
      : {
          isValid: false,
          errors: buildZodErrorText(parsed.error.issues, { value, schema: jsonSchema, names }),
        };
  };
}
