import type { CommitSummary } from '@heynixie/log/records';
import { hasWrittenTable, startRecordWake, subscribeToCommits } from '@heynixie/log/records';
import { runFetchPass } from './run-fetch-pass';
import type { FetchSchedule, PageFetchesOptions } from './types';

// Runs the fetches that the pages of the online devices declare: each when its region shows, and
// again every `refreshMinutes`. A fetch stops when its region shows other content. It returns the
// function that stops the runner, which settles once the pass in progress has ended.
export function startPageFetches(options: PageFetchesOptions): () => Promise<void> {
  const stopping = new AbortController();

  const nudge = { current: Promise.withResolvers<void>() };

  const unsubscribe = options.streams.subscribeToStatus(() => {
    nudge.current.resolve();
  });

  const wake = startRecordWake({
    subscribeToChanges: (onChange) =>
      subscribeToCommits(options.log.writer, onChange, isPageCommit),
    signal: stopping.signal,
  });

  const running = runLoop(options, { signal: stopping.signal, wake, nudge });

  return async () => {
    stopping.abort();

    unsubscribe();

    wake.stop();
    nudge.current.resolve();

    await running;
  };
}

// A pass reads the devices and what their regions show, so a commit that writes none of those tables
// gives it nothing new, except an erasure, which removes keys outside the commit and can forget what
// a region shows. An empty commit goes ahead of such a removal, and an erasure record follows it.
function isPageCommit(commit: CommitSummary): boolean {
  return (
    commit.tables?.size === 0 ||
    [...commit.kinds].some((kind) => kind.startsWith('erasure.')) ||
    hasWrittenTable(commit, ['devices', 'device_layouts', 'device_regions'])
  );
}

interface LoopWaits {
  readonly signal: AbortSignal;
  readonly wake: ReturnType<typeof startRecordWake>;
  readonly nudge: { current: PromiseWithResolvers<void> };
}

async function runLoop(options: PageFetchesOptions, waits: LoopWaits): Promise<void> {
  const schedules = new Map<string, FetchSchedule>();

  while (!waits.signal.aborted) {
    waits.wake.reset();

    waits.nudge.current = Promise.withResolvers<void>();

    const delayMs = await runFetchPass(options, schedules);

    const sleeping = new AbortController();

    await Promise.race([
      waits.wake.wait(),
      waits.nudge.current.promise,
      options.clock.sleep(delayMs, sleeping.signal),
    ]);

    sleeping.abort();
  }
}
