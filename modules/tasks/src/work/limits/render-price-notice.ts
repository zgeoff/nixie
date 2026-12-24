// Why a run with a dollar limit waits before its first request, and what lets it go on.
export function renderPriceNotice(name: string, ownerName: string): string {
  return (
    `The task "${name}" is held: it has a dollar limit, and nixie doesn't know what its model costs. ` +
    `It goes on once ${ownerName} chooses a model with a known price.`
  );
}
