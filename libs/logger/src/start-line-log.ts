import { configure, reset } from '@logtape/logtape';
import { formatLogLine } from './format-log-line';

export interface LineLog {
  readonly stop: () => Promise<void>;
}

export async function startLineLog(writeLine: (line: string) => void): Promise<LineLog> {
  await configure({
    // A test process runs many files, and LogTape refuses a second configure without reset, so a
    // new line log replaces the one a file before it left in place.
    reset: true,
    sinks: {
      // A synchronous sink writes each line before the log call returns, so a line lands in order
      // with what the process prints and never waits in a LogTape buffer at exit.
      lines: (record) => {
        writeLine(formatLogLine(record));
      },
    },
    loggers: [
      { category: ['nixie'], sinks: ['lines'], lowestLevel: 'debug' },
      { category: ['logtape', 'meta'], sinks: [] },
    ],
  });

  return { stop: reset };
}
