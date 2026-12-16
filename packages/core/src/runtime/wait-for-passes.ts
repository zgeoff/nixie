// Resolves with the label of each pass still running when the timeout ends, or none when every
// pass settled first.
export async function waitForPasses(
  passes: ReadonlyMap<Promise<void>, string>,
  timeoutMs: number,
): Promise<readonly string[]> {
  let timer: ReturnType<typeof setTimeout> | undefined;

  const timedOut = new Promise<'timed-out'>((resolve) => {
    timer = setTimeout(() => {
      resolve('timed-out');
    }, timeoutMs);
  });

  const settled = (async () => {
    await Promise.allSettled(passes.keys());

    return 'settled' as const;
  })();

  const result = await Promise.race([settled, timedOut]);

  clearTimeout(timer);

  return result === 'settled' ? [] : [...passes.values()];
}
