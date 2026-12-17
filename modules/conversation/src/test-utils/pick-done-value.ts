// The value of a result that came back done. Any other result throws with the whole result in the
// message, so a test reads the value with no branch of its own and still fails on the wrong kind.
export function pickDoneValue<Result extends { readonly kind: string; readonly value?: unknown }>(
  result: Result,
): Extract<Result, { readonly kind: 'done' }>['value'] {
  if (!isDone(result)) {
    throw new Error(`expected a done result, got ${JSON.stringify(result)}`);
  }

  return result.value;
}

function isDone<Result extends { readonly kind: string }>(
  result: Result,
): result is Extract<Result, { readonly kind: 'done' }> {
  return result.kind === 'done';
}
