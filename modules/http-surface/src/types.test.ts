import { expectTypeOf, test } from 'bun:test';
import type { UntypedCapability } from '@heynixie/kernel';
import type { OperationCapability } from './types.ts';

test('it takes the kernel capability as the capability the transport serves', () => {
  expectTypeOf<UntypedCapability>().toExtend<OperationCapability>();
});
