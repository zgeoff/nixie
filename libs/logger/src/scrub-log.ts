import type { Log } from './types.ts';

// Cuts each known secret from every string of a line, for a log used after the secrets are known.
export function scrubLog(log: Log, scrubText: (text: string) => string): Log {
  return (event, fields, level) => {
    const scrubbed = Object.fromEntries(
      Object.entries(fields ?? {}).map(([name, value]) => [
        name,
        typeof value === 'string' ? scrubText(value) : value,
      ]),
    );

    log(event, scrubbed, level);
  };
}
