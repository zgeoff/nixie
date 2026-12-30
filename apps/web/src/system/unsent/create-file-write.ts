export function createFileWrite() {
  let finish: (() => void) | undefined;

  const promise = new Promise<void>((resolve) => {
    finish = resolve;
  });

  return {
    promise,
    resolve: () => {
      finish?.();
    },
  };
}
