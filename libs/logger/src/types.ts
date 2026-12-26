export type LogLevel = 'debug' | 'info' | 'warn' | 'error';

// IDs, counts, times, statuses, names of operations and classes of errors. Never words from the
// user, a model, a tool, a page or another machine.
export type LogFields = Readonly<Record<string, string | number | boolean | null>>;

// Writes one line before it returns, and never throws. The level is info when left out, and error
// is only for something a person should look at.
export type Log = (event: string, fields?: LogFields, level?: LogLevel) => void;
