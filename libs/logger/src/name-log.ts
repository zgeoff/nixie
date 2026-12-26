import type { Log } from './types.ts';

// The log of one feature, whose name each line carries first.
export function nameLog(log: Log, feature: string): Log {
  return (event, fields, level) => {
    const { feature: _taken, ...rest } = fields ?? {};

    log(event, { feature, ...rest }, level);
  };
}
