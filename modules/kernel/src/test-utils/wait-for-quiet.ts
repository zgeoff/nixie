const QUIET_TURNS = 20;

// Returns once every worker loop on a test host sleeps on the manual clock. The test store answers
// with no timer and no I/O, so a loop with work left always goes on within these turns.
export async function waitForQuiet(): Promise<void> {
  for (let turn = 0; turn < QUIET_TURNS; turn += 1) {
    await new Promise((resolve) => {
      setImmediate(resolve);
    });
  }
}
