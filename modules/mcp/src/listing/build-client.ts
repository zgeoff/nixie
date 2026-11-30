import { Client } from '@modelcontextprotocol/client';
import type { jsonSchemaValidator } from '@modelcontextprotocol/client';
import { AjvJsonSchemaValidator } from '@modelcontextprotocol/client/validators/ajv';

// One schema object for every client: Ajv keeps each schema object it compiles, so a fresh one per
// call would grow its cache with every request.
const provider = new AjvJsonSchemaValidator();

const emptySchema = {};

// The proxy checks each result against the pinned output schema itself, so the client holds each
// result to the empty schema, which accepts every result, and never reads a listing's schema as a
// check of its own.
const acceptAnyResult: jsonSchemaValidator = {
  getValidator: () => provider.getValidator(emptySchema),
};

// The MCP client of one request: no sampling, roots, logging or input-request capability, and an
// input request from the server surfaces as an error, so nothing answers it for you.
export function buildClient(): Client {
  return new Client(
    { name: 'nixie', version: '0.0.0' },
    {
      jsonSchemaValidator: acceptAnyResult,
      versionNegotiation: { mode: 'auto' },
      inputRequired: { autoFulfill: false },
    },
  );
}
