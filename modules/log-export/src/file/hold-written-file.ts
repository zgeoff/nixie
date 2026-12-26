export interface HeldFile {
  // Ends the hold, so a later stop leaves the file. False when nixie already stopped.
  readonly keep: () => boolean;
}

// Removes a written file when nixie stops before the keep. An action can stop after its file is in
// place and before it commits, and then nobody else knows that the file must go.
export function holdWrittenFile(remove: () => void, signal: AbortSignal): HeldFile {
  const state = { isStopped: false };

  const handleStop = () => {
    state.isStopped = true;

    remove();
  };

  if (signal.aborted) {
    handleStop();
  } else {
    signal.addEventListener('abort', handleStop, { once: true });
  }

  return {
    keep: () => {
      signal.removeEventListener('abort', handleStop);

      return !state.isStopped;
    },
  };
}
