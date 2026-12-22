// Why a run with a dollar limit waits before its first request, and what lets it go on.
export function renderPriceNotice(name: string): string {
  return (
    `The task "${name}" is held: it has a dollar limit, and its model has no price, so nixie can't ` +
    'count what it spends. It goes on by itself once the model has a price. Set one in the model ' +
    'settings, or stop the task and create it again with no dollar limit.'
  );
}
