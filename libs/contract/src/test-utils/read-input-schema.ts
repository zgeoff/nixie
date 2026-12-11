import type { AnyProcedureContract } from '@orpc/contract';
import { z } from 'zod';
import { findOnlySchema } from '../contract/find-only-schema';

export function readInputSchema(procedure: AnyProcedureContract, name: string): z.ZodType {
  const schema = findOnlySchema(procedure['~orpc'].inputSchemas, name);

  if (!(schema instanceof z.ZodType)) {
    throw new TypeError(`${name} has no zod input schema`);
  }

  return schema;
}
