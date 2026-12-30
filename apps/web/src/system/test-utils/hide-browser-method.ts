import { onTestFinished } from 'bun:test';

// Runs a test as a browser that has yet to add this method.
export function hideBrowserMethod(target: object, name: string): void {
  const original = Object.getOwnPropertyDescriptor(target, name);

  Object.defineProperty(target, name, { configurable: true, value: undefined });

  onTestFinished(() => {
    if (original === undefined) {
      Reflect.deleteProperty(target, name);
    } else {
      Object.defineProperty(target, name, original);
    }
  });
}
