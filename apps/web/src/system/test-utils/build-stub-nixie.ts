import type { OperationName, OutputOf } from '@heynixie/contract';
import { buildNixieClient } from '@heynixie/contract';
import type { NixieClient } from '../types.ts';
import { pickField } from '../utils/pick-field.ts';

interface StubCall {
  readonly operation: unknown;
  readonly input: unknown;
}

export interface StubNixie {
  readonly nixie: NixieClient;

  // Every operation the page ran, in order.
  readonly calls: readonly StubCall[];
}

// The real client on a stand-in for the browser's fetch, which answers each named operation as done
// with its value. An operation with no value ends as unreachable, as it does for an actor that may
// not reach it.
export function buildStubNixie(values: {
  readonly [Name in OperationName]?: OutputOf<Name>;
}): StubNixie {
  const calls: StubCall[] = [];

  const answers = new Map<unknown, unknown>(Object.entries(values));

  const client = buildNixieClient({
    baseURL: 'http://127.0.0.1',
    fetch: async (_url, init) => {
      const sent: unknown = await new Response(init.body).json();

      const body = pickField(sent, 'json');
      const operation = pickField(body, 'operation');

      calls.push({ operation, input: pickField(body, 'input') });

      const result = answers.has(operation)
        ? { kind: 'done', actionID: 'action-stub', value: answers.get(operation) }
        : { kind: 'unreachable', operation };

      return Response.json({ json: result });
    },
  });

  return { nixie: { client, now: () => 1_800_000_000_000, startTimer: () => () => {} }, calls };
}
