import type { JsonValue, ReadTx } from '@heynixie/kernel';
import type { LoopScope } from '../types.ts';
import type { SentDefinitions } from './types.ts';

// A keyed digest, since the prompt may hold the user's own words. It takes each tool's name, description and
// schema alone, so neither loading a tool nor a change to what it can call reads as a change to it. Nor does a schema that lists its keys in
// another order, as a tool server may once it reconnects.
export function buildDefinitionsDigest(
  tx: Pick<ReadTx<LoopScope>, 'fingerprint'>,
  definitions: SentDefinitions,
): string {
  const tools = definitions.tools.map((tool) => [
    tool.name,
    tool.description,
    sortKeys(tool.inputSchema),
  ]);

  const sources = definitions.versions === undefined ? [] : [definitions.versions];

  return tx.fingerprint(JSON.stringify([definitions.system, tools, ...sources]));
}

function sortKeys(value: JsonValue): JsonValue {
  if (value === null || typeof value !== 'object') {
    return value;
  }

  if (Array.isArray(value)) {
    return value.map((item: JsonValue) => sortKeys(item));
  }

  return Object.fromEntries(
    Object.entries(value)
      .toSorted(([left], [right]) => compareKeys(left, right))
      .map(([key, item]) => [key, sortKeys(item)]),
  );
}

function compareKeys(left: string, right: string): number {
  if (left === right) {
    return 0;
  }

  return left < right ? -1 : 1;
}
