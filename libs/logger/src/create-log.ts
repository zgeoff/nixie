import { LOG_LEVELS } from './constants.ts';
import type { Log, LogFields, LogLevel } from './types.ts';

export interface LogOptions {
  // Gets each line whole, with its newline. A line it throws on is lost, and the work goes on.
  readonly write: (text: string) => void;
  readonly clock: { readonly now: () => number };

  // The lowest level that is written.
  readonly level: LogLevel;
}

// Writes each event as one line of JSON: the time, the event, the level unless it is info, then the
// fields.
export function createLog(options: LogOptions): Log {
  const lowest = LOG_LEVELS.indexOf(options.level);

  return (event, fields = {}, level = 'info') => {
    if (LOG_LEVELS.indexOf(level) < lowest) {
      return;
    }

    const envelope = {
      time: new Date(options.clock.now()).toISOString(),
      event,
      ...(level === 'info' ? {} : { level }),
    };

    try {
      options.write(`${JSON.stringify({ ...envelope, ...pickPlainFields(fields) })}\n`);
    } catch {
      // Nothing is left to tell it to.
    }
  };
}

// A caller with an untyped value could pass an object, which can hold anything, such as a message.
function pickPlainFields(fields: LogFields): Record<string, unknown> {
  return Object.fromEntries(
    Object.entries(fields).filter(
      ([name, value]: [string, unknown]) =>
        !['time', 'event', 'level'].includes(name) &&
        (value === null || ['string', 'number', 'boolean'].includes(typeof value)),
    ),
  );
}
