import { z } from 'zod';
import type { InstalledOperation } from '../kernel-parts.ts';
import type { Listing } from '../types.ts';
import { buildToolName } from './build-tool-name.ts';

export function buildListing(entry: InstalledOperation): Listing {
  return { ...buildLazyListing(entry, {}) };
}

// A listing whose schemas are worked out each time they are read.
export function buildLazyListing<Extra extends object>(
  entry: InstalledOperation,
  extra: Extra,
): Listing & Extra {
  const operation = entry.operation;

  return {
    ...extra,
    operation: entry.name,
    toolName: buildToolName(entry.name, operation.toolName),
    description: operation.description,
    get input() {
      return z.toJSONSchema(operation.input, { io: 'input' });
    },
    get output() {
      return z.toJSONSchema(operation.output, { io: 'output' });
    },
    get refusal() {
      return operation.refusal === undefined ? null : z.toJSONSchema(operation.refusal);
    },
    effects: entry.effects,
    content: operation.content ?? null,
    keepsResult: isEntryResultKept(entry),
  };
}

// Whether a repeat under the same key gives a result again: what the first became, or a new read of a
// live view. A secret comes back only once.
export function isEntryResultKept(entry: InstalledOperation): boolean {
  return (entry.operation.secret?.output?.length ?? 0) === 0;
}
