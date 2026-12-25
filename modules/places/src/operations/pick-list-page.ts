export interface ListPage<Item> {
  readonly items: readonly Item[];

  // the ID that asks for the next page, or null on the last one
  readonly nextAfter: string | null;
}

// The items after the one with the ID, at most limit of them, or null when no item has that ID.
export function pickListPage<Item extends { readonly id: string }>(
  items: readonly Item[],
  after: string | undefined,
  limit: number,
): ListPage<Item> | null {
  const start = after === undefined ? 0 : items.findIndex((item) => item.id === after) + 1;

  if (after !== undefined && start === 0) {
    return null;
  }

  const page = items.slice(start, start + limit);
  const hasMore = start + limit < items.length;

  return { items: page, nextAfter: hasMore ? (page.at(-1)?.id ?? null) : null };
}
