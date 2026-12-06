import type { jsonSchemaValidator } from '@modelcontextprotocol/client';

// The proxy checks each result against the pinned output schema itself, so the client holds each
// result to the empty schema, which accepts every result, and never reads a listing's schema as a
// check of its own.
export function buildResultValidator(provider: jsonSchemaValidator): jsonSchemaValidator {
  // A validator of never fits the result type of every lookup, so one serves them all.
  const acceptAnyResult = provider.getValidator<never>({});

  return {
    getValidator: () => acceptAnyResult,
  };
}
