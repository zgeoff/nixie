import { onTestFinished } from 'bun:test';

// Every thread that starts from now until the test ends, in order. Terminate one to end a store's
// thread the way a crash does, because the store doesn't hear who ended it.
export function recordWorkers(): readonly Worker[] {
  const workers: Worker[] = [];
  const original = globalThis.Worker;

  globalThis.Worker = new Proxy(original, {
    construct: (target, args: ConstructorParameters<typeof Worker>) => {
      const worker: Worker = Reflect.construct(target, args);

      workers.push(worker);

      return worker;
    },
  });

  onTestFinished(() => {
    globalThis.Worker = original;
  });

  return workers;
}
