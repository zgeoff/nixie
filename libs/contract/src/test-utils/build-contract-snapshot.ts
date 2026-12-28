import type { AnySchema } from '@orpc/contract';
import { getAsyncIteratorObjectSchemasDetails } from '@orpc/contract';
import { isRecord } from '@zgeoff/std';
import { z } from 'zod';
import { HANDLER_ERROR_STATUS_MAP } from '../errors/handler-error-status-map.ts';

export interface ProcedureSnapshot {
  readonly input: readonly unknown[];
  readonly output: readonly unknown[] | { readonly yield: readonly unknown[] };
  readonly errors: Readonly<Record<string, unknown>>;
}

// The wire shape of each procedure of a contract, keyed by its dotted path: the JSON Schema of its
// input and output, or of each value a stream yields, and each typed error's status and data. A
// change to any of them changes the snapshot, so a break shows in review.
export function buildContractSnapshot(
  contract: unknown,
  errorStatuses = HANDLER_ERROR_STATUS_MAP,
): Record<string, ProcedureSnapshot> {
  return Object.fromEntries(
    collectProcedures(contract, [], errorStatuses).toSorted(([left], [right]) =>
      left.localeCompare(right),
    ),
  );
}

function collectProcedures(
  node: unknown,
  path: readonly string[],
  errorStatuses: Readonly<Record<string, number>>,
): [string, ProcedureSnapshot][] {
  if (!isRecord(node)) {
    return [];
  }

  const definition = node['~orpc'];

  if (isRecord(definition)) {
    return [[path.join('.'), buildProcedureSnapshot(definition, errorStatuses)]];
  }

  return Object.entries(node).flatMap(([key, child]) =>
    collectProcedures(child, [...path, key], errorStatuses),
  );
}

function buildProcedureSnapshot(
  definition: Record<string, unknown>,
  errorStatuses: Readonly<Record<string, number>>,
): ProcedureSnapshot {
  const inputSchemas = pickSchemas(definition['inputSchemas']);
  const outputSchemas = pickSchemas(definition['outputSchemas']);
  const stream = getAsyncIteratorObjectSchemasDetails(outputSchemas);

  return {
    input: inputSchemas.map((schema) => toJSONSchema(schema, 'input')),
    output:
      stream === undefined
        ? outputSchemas.map((schema) => toJSONSchema(schema, 'output'))
        : { yield: stream.yieldSchemas.map((schema) => toJSONSchema(schema, 'output')) },
    errors: buildErrorsSnapshot(definition['errorMap'], errorStatuses),
  };
}

function pickSchemas(value: unknown): AnySchema[] {
  return Array.isArray(value) ? value.filter((schema: unknown) => isSchema(schema)) : [];
}

function isSchema(value: unknown): value is AnySchema {
  return isRecord(value) && '~standard' in value;
}

// A schema that JSON Schema can't express, such as a transform or z.file(), shows as {}, so a
// change from one such schema to another leaves the snapshot alone; the contract's diff shows it
function toJSONSchema(schema: unknown, io: 'input' | 'output'): unknown {
  return isZodSchema(schema) ? z.toJSONSchema(schema, { io, unrepresentable: 'any' }) : null;
}

function isZodSchema(value: unknown): value is z.ZodType {
  return value instanceof z.ZodType;
}

function buildErrorsSnapshot(
  errorMap: unknown,
  errorStatuses: Readonly<Record<string, number>>,
): Record<string, unknown> {
  if (!isRecord(errorMap)) {
    return {};
  }

  return Object.fromEntries(
    Object.entries(errorMap)
      .toSorted(([left], [right]) => left.localeCompare(right))
      .map(([code, item]) => {
        const status = Object.hasOwn(errorStatuses, code) ? errorStatuses[code] : undefined;
        const data = isRecord(item) ? item['data'] : undefined;

        return [
          code,
          {
            status: status ?? 400,
            data: isZodSchema(data) ? toJSONSchema(data, 'output') : null,
          },
        ];
      }),
  );
}
