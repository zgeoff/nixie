import type { OperationName, OutputOf, WireActionResult } from '@heynixie/contract';
import { buildNixieClient } from '@heynixie/contract';
import type { NixieClient } from '../types.ts';
import { pickField } from '../utils/pick-field.ts';

interface StubCall {
  readonly operation: unknown;
  readonly input: unknown;

  // The name of the press, or left out of a read.
  readonly clientActionID?: unknown;
}

export interface StubNixie {
  readonly nixie: NixieClient;

  // Every operation the page ran, in order.
  readonly calls: readonly StubCall[];

  // Answers the operation with this value from the next call on, as nixie does after a change.
  readonly updateValue: <Name extends OperationName>(name: Name, value: OutputOf<Name>) => void;

  // Holds each answer of the operation until the test resolves the gate, or loses it, as an
  // unreachable nixie does, once the test rejects the gate.
  readonly hold: (name: OperationName) => PromiseWithResolvers<void>;

  // Answers the operation at once from the next call on, as before a hold.
  readonly release: (name: OperationName) => void;
}

// The real client on a stand-in for the browser's fetch, which answers each named operation as done
// with its value, or with the whole result given for it. An operation with neither ends as
// unreachable, as it does for an actor that may not reach it.
export function buildStubNixie(
  values: { readonly [Name in OperationName]?: OutputOf<Name> },
  results: Readonly<Partial<Record<OperationName, WireActionResult>>> = {},
): StubNixie {
  const calls: StubCall[] = [];

  const gates = new Map<unknown, Promise<void>>();

  const answers = new Map<unknown, unknown>([
    ...Object.entries(values).map(
      ([name, value]) => [name, { kind: 'done', actionID: 'action-stub', value }] as const,
    ),
    ...Object.entries(results),
  ]);

  const client = buildNixieClient({
    baseURL: 'http://127.0.0.1',
    fetch: async (_url, init) => {
      const sent: unknown = await new Response(init.body).json();

      const body = pickField(sent, 'json');
      const operation = pickField(body, 'operation');
      const clientActionID = pickField(body, 'clientActionID');

      calls.push({
        operation,
        input: pickField(body, 'input'),
        ...(clientActionID === undefined ? {} : { clientActionID }),
      });

      await gates.get(operation);

      const result = answers.get(operation) ?? { kind: 'unreachable', operation };

      return Response.json({ json: result });
    },
  });

  return {
    nixie: {
      client,
      now: () => 1_800_000_000_000,
      page: { isShown: () => true, subscribe: () => () => {} },
      startTimer: () => () => {},
    },
    calls,
    hold: (name) => {
      const gate = Promise.withResolvers<void>();

      gates.set(name, gate.promise);

      return gate;
    },
    release: (name) => {
      gates.delete(name);
    },
    updateValue: (name, value) => {
      answers.set(name, { kind: 'done', actionID: 'action-stub', value });
    },
  };
}
