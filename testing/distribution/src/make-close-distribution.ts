// Bun retains finished hooks. Drain the list and keep the hook outside the host's scope.
export function makeCloseDistribution(
  searches: { readonly close: () => Promise<void> }[],
  closeModel: () => void,
): () => Promise<void> {
  return async () => {
    const errors: unknown[] = [];

    for (const resource of [...searches.splice(0), { close: closeModel }]) {
      try {
        await resource.close();
      } catch (error) {
        errors.push(error);
      }
    }

    if (errors.length === 1) {
      throw errors[0];
    }

    if (errors.length > 1) {
      throw new AggregateError(errors, 'test distribution cleanup failed');
    }
  };
}
