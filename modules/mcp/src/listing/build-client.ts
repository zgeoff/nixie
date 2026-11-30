import { Client } from '@modelcontextprotocol/client';
import { AjvJsonSchemaValidator } from '@modelcontextprotocol/client/validators/ajv';
import { buildResultValidator } from './build-result-validator';

const acceptAnyResult = buildResultValidator(new AjvJsonSchemaValidator());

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
