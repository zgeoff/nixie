export type BeforeAbort<T> =
  | { readonly kind: 'value'; readonly value: T }
  | { readonly kind: 'aborted' };

interface AbortState {
  isLate: boolean;
}

// Gives `aborted` at once for a signal that already has. A value that comes after the abort goes
// to `onLate`, so what it holds can be let go, and a late rejection is dropped.
export async function resolveBeforeAbort<T>(
  promise: Promise<T>,
  signal: AbortSignal,
  onLate: (value: T) => void = () => {},
): Promise<BeforeAbort<T>> {
  const aborted = Promise.withResolvers<BeforeAbort<T>>();
  const state: AbortState = { isLate: false };

  const onAbort = () => {
    state.isLate = true;

    aborted.resolve({ kind: 'aborted' });
  };

  if (signal.aborted) {
    onAbort();
  } else {
    signal.addEventListener('abort', onAbort, { once: true });
  }

  try {
    return await Promise.race([resolveValue(promise, state, onLate), aborted.promise]);
  } finally {
    signal.removeEventListener('abort', onAbort);
  }
}

async function resolveValue<T>(
  promise: Promise<T>,
  state: AbortState,
  onLate: (value: T) => void,
): Promise<BeforeAbort<T>> {
  try {
    const value = await promise;

    if (state.isLate) {
      onLate(value);
    }

    return { kind: 'value', value };
  } catch (error) {
    if (state.isLate) {
      return { kind: 'aborted' };
    }

    throw error;
  }
}
