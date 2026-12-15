import type { IndexEntry } from './types.ts';

// Renders the compact capability index a harness puts in the execute tool's description.
export function formatIndex(index: readonly IndexEntry[]): string {
  const lines = index.map(
    (entry) => `- ${entry.feature}: ${entry.summary} (${entry.operations.join(', ')})`,
  );

  return [
    'Run a JavaScript async function body. `api` is in scope; each call returns a promise.',
    'Call `await api.describe("<feature>")` for signatures and examples, then',
    '`await api.<feature>.<operation>(input)`. Return the value you want back.',
    'Installed features:',
    ...lines,
  ].join('\n');
}
