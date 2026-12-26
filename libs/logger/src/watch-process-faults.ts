import { createLog } from './create-log.ts';
import type { LogOptions } from './create-log.ts';
import { toErrorFields } from './to-error-fields.ts';

export interface FaultWatchOptions extends Pick<LogOptions, 'clock'> {
  readonly process: Pick<NodeJS.Process, 'exitCode' | 'on'>;

  // Prints one line, and ends it itself.
  readonly print: (line: string) => void;
}

// Logs each error that nothing in the process caught, such as a promise that nobody waits on, by its
// class alone. Bun would print its message and source. The process goes on, as it does without this,
// and exits 1 unless it sets another code later.
export function watchProcessFaults(options: FaultWatchOptions): void {
  const log = createLog({
    write: (text) => {
      options.print(text.trimEnd());
    },
    clock: options.clock,
    level: 'error',
  });

  const onFault = (error: unknown): void => {
    log('process.uncaught_error', { ...toErrorFields(error) }, 'error');

    options.process.exitCode = 1;
  };

  options.process.on('uncaughtException', onFault);
  options.process.on('unhandledRejection', onFault);
}
