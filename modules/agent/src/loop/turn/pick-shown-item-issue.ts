// A namespace, an ID and a whole version, such as memory:k3f9@4: the loop stores shown items in the
// clear, so a shown item may hold nothing else.
const SHOWN_ITEM = /^[a-z][a-z0-9-]{0,31}:[A-Za-z0-9_-]{1,64}@(?:0|[1-9][0-9]{0,15})$/u;

// What is wrong with a context block's or a tool result's shown items, or null.
export function pickShownItemIssue(shownItems: readonly string[]): string | null {
  const bad = shownItems.find((shownItem) => !SHOWN_ITEM.test(shownItem));

  return bad === undefined
    ? null
    : `a shownItem is not <namespace>:<id>@<version>, such as memory:k3f9@4 (it has ${String(bad.length)} characters)`;
}
