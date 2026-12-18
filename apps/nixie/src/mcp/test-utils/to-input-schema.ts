import { z } from 'zod';

const jsonObject = z.record(z.string(), z.json());

export type JsonSchema = z.infer<typeof jsonObject>;

// The Zod schema that holds an input to a server's own JSON Schema, and reads back as that same JSON
// Schema, so the model sees what the server wrote. null for one that nixie can't check an input against.
export function toInputSchema(form: JsonSchema): z.ZodType<JsonSchema> | null {
  try {
    // A pipe has no schema above it, which Zod would look up as it writes the JSON Schema.
    const schema = z.unknown().pipe(z.fromJSONSchema(form)).pipe(jsonObject);

    // oxlint-disable-next-line eslint/no-underscore-dangle -- Zod keeps this hook there
    schema._zod.toJSONSchema = () => ({ ...form });

    return schema;
  } catch {
    return null;
  }
}
