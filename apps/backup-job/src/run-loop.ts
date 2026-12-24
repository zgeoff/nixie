import { toErrorFields } from '@heynixie/logger';
import type { Log } from '@heynixie/logger';
import type { Clock } from '@zgeoff/std';

export interface LoopOptions {
  // How long after one pass the next one starts.
  readonly everyMs: number;
  readonly clock: Pick<Clock, 'sleep'>;

  // Ends the loop between two passes, and never cuts one short.
  readonly stop: AbortSignal;
  readonly log: Log;
}

// Makes one pass after another until it is told to stop. A pass that fails leaves the next one to try.
export async function runLoop(
  runPass: () => Promise<unknown>,
  options: LoopOptions,
): Promise<void> {
  options.log('backup.loop_started', { everyMs: options.everyMs });

  while (!options.stop.aborted) {
    try {
      await runPass();
    } catch (error) {
      if (options.stop.aborted) {
        options.log('backup.stopped', { ...toErrorFields(error) });

        return;
      }

      options.log('backup.failed', { ...toErrorFields(error) }, 'error');
    }

    await options.clock.sleep(options.everyMs, options.stop);
  }
}
