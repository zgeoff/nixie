import type { parseConfig } from './parse-config.ts';
import type { readUsage } from './read-usage.ts';

export type Fields = Readonly<Record<string, unknown>>;

export type Prices = ReturnType<typeof parseConfig>['prices'];

export type ReadUsage = ReturnType<typeof readUsage>;

export type Period = 'day' | 'month';

export type StreamEnd = 'complete' | 'cancelled' | 'failed';

export type ChargeReason = 'no_usage' | 'cut' | 'shutdown' | 'upstream_failed' | 'body_failed';

// Only fixed labels and numeric metadata can reach stderr. Provider errors can quote the request.
export type GatewayLog = (
  entry:
    | {
        event:
          | 'upstream.failed'
          | 'upstream.body_failed'
          | 'upstream.stream_error'
          | 'counter.read_failed'
          | 'counter.write_failed'
          | 'counter.mark_failed';
      }
    | { event: 'upstream.refused'; status: number }
    | { event: 'count.cut_off'; replies: number }
    | { event: 'count.lost'; reason: ChargeReason | 'update_failed' | 'stored' }
    | { event: 'count.estimated'; reason: ChargeReason; micros: number }
    | { event: 'limit.reached'; periods: readonly Period[] },
) => void;
