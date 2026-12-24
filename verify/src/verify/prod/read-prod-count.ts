import { WringerError } from '@wringer/core';
import type { Endpoints } from '@wringer/core';
import { createReaderClient } from '../harness/app-client.ts';
import type { ReaderClient } from '../harness/app-client.ts';
import type { Env } from './types.ts';

// Counts what one read of prod returns, on the token that can only read. What it returns is somebody's
// data, so no more than the count leaves this function, and wringer keeps no evidence of it.
export async function readProdCount(
  env: Env,
  endpoints: Endpoints,
  read: (client: ReaderClient) => Promise<number>,
): Promise<number> {
  const token = env['NIXIE_PROD_TOKEN'] ?? '';
  const url = endpoints['web'];

  if (token === '' || url === undefined) {
    throw new WringerError('environment', {
      message: 'The prod reads need NIXIE_PROD_URL and NIXIE_PROD_TOKEN.',
      hint: "Set NIXIE_PROD_URL to nixie's address and NIXIE_PROD_TOKEN to its read-only token; the verify skill says where they live.",
    });
  }

  try {
    return await read(createReaderClient(String(url), token));
  } catch (error) {
    // the error of a refused read can quote what nixie sent, so only its class is printed
    throw new WringerError('check-failed', {
      message: `nixie refused the read, or did not answer it: ${error instanceof Error ? error.constructor.name : 'unknown'}`,
    });
  }
}
