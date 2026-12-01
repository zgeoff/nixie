import type { NotebookSearch } from './parse-notebook-search';

// The search that turns the retired toggle on or off and keeps every other parameter.
export function makeRetiredSearch(showRetired: boolean) {
  return (previous: NotebookSearch): NotebookSearch => ({
    ...previous,
    retired: showRetired ? (1 as const) : undefined,
  });
}
