// Yields each value on a later turn of the event loop, as a worker dialect's rows arrive.
export async function* readRowsByTurn<T>(values: readonly T[]): AsyncIterableIterator<T> {
  for (const value of values) {
    await new Promise((resolve) => {
      setImmediate(resolve);
    });

    yield value;
  }
}
