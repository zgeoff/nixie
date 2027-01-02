// A new phrase can keep the last matches in view. A change of account or filters cannot.
export function buildSearchOptions(...filters: readonly (string | boolean | undefined)[]) {
  const searchScope = JSON.stringify(filters);

  return {
    meta: { searchScope },
    placeholderData<Data>(
      previous: Data | undefined,
      query: { readonly meta: Record<string, unknown> | undefined } | undefined,
    ) {
      return query?.meta?.['searchScope'] === searchScope ? previous : undefined;
    },
  };
}
