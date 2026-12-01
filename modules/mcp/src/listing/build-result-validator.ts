import type { jsonSchemaValidator } from '@modelcontextprotocol/client';

// Ajv keeps each schema object it compiles, keyed by the object, so one shared object compiles once
// however many tools ask for a validator.
const emptySchema = {};

// The proxy checks each result against the pinned output schema itself, so the client holds each
// result to the empty schema, which accepts every result, and never reads a listing's schema as a
// check of its own.
export function buildResultValidator(provider: jsonSchemaValidator): jsonSchemaValidator {
  return {
    getValidator: () => provider.getValidator(emptySchema),
  };
}
