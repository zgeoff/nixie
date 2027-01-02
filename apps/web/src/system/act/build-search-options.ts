// A new phrase or filter keeps the last matches in view until its answer arrives. A change of what the
// list belongs to, such as another conversation, cannot.
export function buildSearchOptions(...owners: readonly (string | boolean | undefined)[]) {
  const searchScope = JSON.stringify(owners);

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
