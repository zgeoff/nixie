import type { LogRecord as ContractRecord } from '@heynixie/contract';
import type { LogRecord } from '@heynixie/log/records';
import { modelSessionOpenedCodec } from '@heynixie/models';

type Rebuild = NonNullable<ContractRecord['rebuild']>;

// The reason a turn opened its session from the log, for the record of a rebuilt session alone. A
// session that no reason replaced, such as one the picker did not keep, carries a null reason.
export function toRebuild(record: LogRecord): Rebuild | undefined {
  if (record.kind !== 'model.session_opened') {
    return undefined;
  }

  const opened = modelSessionOpenedCodec.tryDecodePartial(record.payload);

  return opened?.kind === 'rebuild' ? { reason: opened.reason ?? null } : undefined;
}
