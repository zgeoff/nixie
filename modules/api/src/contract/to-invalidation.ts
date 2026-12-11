import type { LogRecord as ContractRecord } from '@heynixie/contract';
import type { LogRecord } from '@heynixie/log/records';
import { modelSessionInvalidatedCodec } from '@heynixie/models';

export function toInvalidation(record: LogRecord): Pick<ContractRecord, 'invalidation'> {
  const scope =
    record.kind === modelSessionInvalidatedCodec.kind
      ? modelSessionInvalidatedCodec.tryDecodePartial(record.payload)?.scope
      : undefined;

  return scope === undefined ? {} : { invalidation: { scope } };
}
