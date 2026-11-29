import type { LogRecord as ContractRecord } from '@heynixie/contract';
import type { LogRecord } from '@heynixie/log';
import { modelSessionOpenedCodec } from '@heynixie/models';

type Rebuild = NonNullable<ContractRecord['rebuild']>;

// The reason a turn opened its session from the log, for the record of a rebuilt session alone.
export function toRebuild(record: LogRecord): Rebuild | undefined {
  if (record.kind !== 'model.session_opened') {
    return undefined;
  }

  const opened = modelSessionOpenedCodec.tryDecodePartial(record.payload);

  return opened?.kind === 'rebuild' && opened.reason !== undefined && opened.reason !== null
    ? { reason: opened.reason }
    : undefined;
}
