export interface NixieSupervision {
  // aborted once something stops the harness, and nixie with it
  readonly stopped: AbortSignal;

  readonly waitForExit: () => Promise<unknown>;
  readonly restart: () => Promise<void>;
  readonly onRunningChange: (isRunning: boolean) => void;

  // ends the harness, because no check can pass without nixie
  readonly onRestartFailed: (error: Error) => void;
}

// Starts nixie again after each exit, until the harness stops or a start fails.
export async function superviseNixie(supervision: NixieSupervision): Promise<void> {
  for (;;) {
    await supervision.waitForExit();

    supervision.onRunningChange(false);

    if (supervision.stopped.aborted) {
      return;
    }

    try {
      await supervision.restart();
    } catch (error) {
      if (!supervision.stopped.aborted) {
        supervision.onRestartFailed(
          new Error('nixie exited, and the harness could not start it again', { cause: error }),
        );
      }

      return;
    }

    supervision.onRunningChange(true);
  }
}
