import { parseLogLine } from './parse-log-line.ts';

// The event of each line at error. A line that is no log object counts as an error too.
export function collectErrorEvents(logText: string): readonly string[] {
  return logText
    .split('\n')
    .filter((line) => line.trim() !== '')
    .flatMap((line) => {
      const parsed = parseLogLine(line);

      if (parsed === null) {
        return ['unparsed line'];
      }

      return parsed.level === 'error' ? [parsed.event] : [];
    });
}
