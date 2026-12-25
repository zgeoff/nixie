// Runs the work each time the returned function is called, one run at a time. Calls that come during a
// run share the one after it.
export function startUpdates(work: () => Promise<void>): () => void {
  const state = { isRunning: false, isStale: false };

  const run = async (): Promise<void> => {
    state.isRunning = true;

    while (state.isStale) {
      state.isStale = false;

      await work();
    }

    state.isRunning = false;
  };

  return () => {
    state.isStale = true;

    if (!state.isRunning) {
      void run();
    }
  };
}
