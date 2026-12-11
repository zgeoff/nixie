import type { OpenAPIDocument } from '@orpc/openapi';
import { OpenAPIGenerator } from '@orpc/openapi';
import { ZodToJsonSchemaConverter } from '@orpc/zod';
import { contract } from './contract';
import { ERROR_STATUS_MAP } from './error-status-map';

export function buildOpenAPIDocument(): Promise<OpenAPIDocument<'3.1.1'>> {
  const generator = new OpenAPIGenerator({ converters: [new ZodToJsonSchemaConverter()] });

  return generator.generate(contract, {
    version: '3.1.1',
    base: { info: { title: 'nixie', version: '0' } },
    errorStatusMap: { ...ERROR_STATUS_MAP },
  });
}
