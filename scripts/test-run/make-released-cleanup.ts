// Runs the cleanup once, and lets go of it first. It is made in a file of its own, so that it can
// reach nothing but the cleanup.
export function makeReleasedCleanup(cleanup: () => unknown): () => Promise<void> {
  const held: { cleanup: (() => unknown) | null } = { cleanup };

  return async () => {
    const run = held.cleanup;

    held.cleanup = null;

    await run?.();
  };
}
