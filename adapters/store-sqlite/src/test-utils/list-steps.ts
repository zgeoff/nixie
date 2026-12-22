// Yields each row, and runs each function in its place between them, so a test can act while a reader
// of the rows is part way through.
export async function* listSteps<Row extends readonly unknown[]>(
  steps: readonly (Row | (() => void))[],
): AsyncGenerator<Row> {
  for (const step of steps) {
    // Lets the reader take the row before, as a real read between two rows would.
    await Promise.resolve();

    if (typeof step === 'function') {
      step();
    } else {
      yield step;
    }
  }
}
