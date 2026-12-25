import type { TabReply } from './build-stop.ts';

// Runs what changes the page, such as a press. The ask is not answered before it has ended, and once
// the ask was given up nothing more starts.
export type RunAct = <Result>(run: () => Promise<Result>) => Promise<Result | 'given-up'>;

// how long an ask that was given up gets to end by itself, less than the daemon gives it
const END_LIMIT_MS = 3000;

// What an ask on a page gives, or its stop when it still reads or loads a page some time after its
// signal aborted, as on a page that never yields. An act under way holds the stop back until it has
// ended, so that nothing lands on the page after the reply.
export async function settleByAbort(
  answer: (runAct: RunAct) => Promise<TabReply>,
  signal: AbortSignal,
  stop: TabReply,
): Promise<TabReply> {
  const late = Promise.withResolvers<TabReply>();

  const state: { timer?: ReturnType<typeof setTimeout>; isLate: boolean; isActing: boolean } = {
    isLate: false,
    isActing: false,
  };

  const stopWhenLate = (): void => {
    if (state.isLate && !state.isActing) {
      late.resolve(stop);
    }
  };

  const startWait = (): void => {
    state.timer = setTimeout(() => {
      state.isLate = true;

      stopWhenLate();
    }, END_LIMIT_MS);
  };

  const runAct: RunAct = async (run) => {
    if (signal.aborted) {
      return 'given-up';
    }

    state.isActing = true;

    try {
      return await run();
    } finally {
      state.isActing = false;

      stopWhenLate();
    }
  };

  if (signal.aborted) {
    startWait();
  } else {
    signal.addEventListener('abort', startWait);
  }

  try {
    return await Promise.race([answer(runAct), late.promise]);
  } finally {
    signal.removeEventListener('abort', startWait);

    clearTimeout(state.timer);
  }
}
