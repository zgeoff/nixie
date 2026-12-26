export interface Waker {
  readonly wake: () => void;

  // A fresh signal for the next sleep; a wake since the last call aborts it at once.
  readonly arm: () => AbortSignal;
}

export function createWaker(): Waker {
  let controller = new AbortController();

  let isWoken = false;

  return {
    wake: () => {
      isWoken = true;

      controller.abort();
    },
    arm: () => {
      controller = new AbortController();

      if (isWoken) {
        controller.abort();
      }

      isWoken = false;

      return controller.signal;
    },
  };
}
