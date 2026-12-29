import { z } from 'zod';
import { freezeDeep } from '../act/freeze-deep.ts';
import { buildFieldSchema } from '../authoring/build-field-schema.ts';
import { linkedFieldSchemas } from '../authoring/linked-field-schemas.ts';
import type { InstalledOperation } from '../kernel-parts.ts';
import type { Listing } from '../types.ts';
import { buildToolName } from './build-tool-name.ts';

export function buildListing(entry: InstalledOperation, acceptsMarkedOutput = false): Listing {
  return { ...buildLazyListing(entry, {}, acceptsMarkedOutput) };
}

// A listing whose schemas are worked out when they are first read.
export function buildLazyListing<Extra extends object>(
  entry: InstalledOperation,
  extra: Extra,
  acceptsMarkedOutput = false,
): Listing & Extra {
  const operation = entry.operation;

  return {
    ...extra,
    operation: entry.name,
    group: { name: entry.feature, about: entry.about },
    toolName: buildToolName(entry.name, operation.toolName),
    description: operation.description,
    isFromOutside: entry.broughtBy !== null,
    get input() {
      return resolveSchema(inputSchemas, operation.input, 'input');
    },
    get output() {
      return resolveSchema(outputSchemas, operation.output, 'output');
    },
    get refusal() {
      return operation.refusal === undefined
        ? null
        : resolveSchema(outputSchemas, operation.refusal, 'output');
    },
    effects: entry.effects,
    content: operation.content ?? null,
    pins: operation.pins ?? {},
    keepsResult: isEntryResultKept(entry, acceptsMarkedOutput),
  };
}

// The JSON schema of each type an operation declares, which never changes. Every step of a turn lists
// every tool, so each is worked out once.
const inputSchemas = new WeakMap<z.ZodType, JSONSchema>();
const outputSchemas = new WeakMap<z.ZodType, JSONSchema>();

type JSONSchema = Listing['input'];

function resolveSchema(
  known: WeakMap<z.ZodType, JSONSchema>,
  type: z.ZodType,
  io: 'input' | 'output',
): JSONSchema {
  const found = known.get(type);

  if (found !== undefined) {
    return found;
  }

  // Every caller shares it, so one that changes it fails.
  const schema = freezeDeep(z.toJSONSchema(type, { io }));

  known.set(type, schema);

  let fieldSchema: unknown = null;

  linkedFieldSchemas.set(schema, () => (fieldSchema ??= buildFieldSchema(type, io)));

  return schema;
}

// Whether a repeat under the same key gives a result again: what the first became, or a new read of a
// live view. A caller that takes the full secret output sees it only once.
export function isEntryResultKept(entry: InstalledOperation, acceptsMarkedOutput = false): boolean {
  return acceptsMarkedOutput || (entry.operation.secret?.output?.length ?? 0) === 0;
}
