import type { Log } from '@heynixie/kernel';

// The log of a command that prints plain lines, such as an install: each line as a warning.
export function makePlainLog(print: (line: string) => void): Log {
  return (event, fields = {}) => {
    const facts = Object.entries(fields).map(([name, value]) => `${name} ${String(value)}`);

    print(`warning: ${[event, ...facts].join(', ')}`);
  };
}
