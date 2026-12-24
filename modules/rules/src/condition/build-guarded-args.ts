// The condition library reads the code and the summary, as it does of its own errors.
class HiddenArgumentError extends Error {
  override readonly name = 'HiddenArgumentError';

  readonly code = 'no_such_key';

  readonly summary: string;

  constructor(argument: string) {
    super('a condition read an argument it may not read');

    this.summary = `No such key: ${argument}`;
  }
}

// The library answers that a key left out is absent, so only a read that throws makes a presence test
// or a count fail. It fails as a direct read of a missing key does.
export function buildGuardedArgs(
  args: Readonly<Record<string, unknown>>,
  hidden: ReadonlySet<string>,
): Record<string, unknown> {
  const [first = ''] = hidden;

  return new Proxy(
    { ...args },
    {
      getOwnPropertyDescriptor: (target, key) => {
        if (typeof key === 'string' && hidden.has(key)) {
          throw new HiddenArgumentError(key);
        }

        return Reflect.getOwnPropertyDescriptor(target, key);
      },
      ownKeys: () => {
        throw new HiddenArgumentError(first);
      },
    },
  );
}
