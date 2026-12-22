import type { ThreadRoundEnd } from '../turn/run-thread-work.ts';

export interface HeardWork {
  readonly interrupted: AbortSignal;
  readonly runWork: () => Promise<ThreadRoundEnd>;

  // Records the interrupt, and returns false when no turn is open.
  readonly writeHeard: () => Promise<boolean>;
}

// Runs the work, and records an interrupt as soon as the step hears it. Work that ended before the
// record was kept runs once more, so the turn ends now and not at its next try.
export async function runUntilHeard(work: HeardWork): Promise<ThreadRoundEnd> {
  if (work.interrupted.aborted) {
    await work.writeHeard();

    return work.runWork();
  }

  const heard: { writing: Promise<PromiseSettledResult<boolean>[]> } = {
    writing: Promise.resolve([]),
  };

  const hear = () => {
    // It fails only once the step is over, which the work finds for itself.
    heard.writing = Promise.allSettled([work.writeHeard()]);
  };

  work.interrupted.addEventListener('abort', hear, { once: true });

  try {
    const ended = await work.runWork();
    const [written] = await heard.writing;

    return written?.status === 'fulfilled' && written.value ? await work.runWork() : ended;
  } finally {
    work.interrupted.removeEventListener('abort', hear);
  }
}
