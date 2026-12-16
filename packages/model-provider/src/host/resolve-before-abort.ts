export type BeforeAbort<T> =
  | { readonly kind: 'value'; readonly value: T }
  | { readonly kind: 'aborted' };

// Gives aborted at once for a signal that already has. A value that comes after the abort goes to
// onLate, so what it holds can be let go, and a late rejection is dropped.
export async function resolveBeforeAbort<T>(
  promise: Promise<T>,
  signal: AbortSignal,
  onLate: (value: T) => void = ignoreLate,
): Promise<BeforeAbort<T>> {
  const aborted = Promise.withResolvers<BeforeAbort<T>>();
  const state = { isLate: false };

  const onAbort = (): void => {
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

function ignoreLate(): void {
  // nothing to let go
}

interface LateState {
  readonly isLate: boolean;
}

async function resolveValue<T>(
  promise: Promise<T>,
  state: LateState,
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
