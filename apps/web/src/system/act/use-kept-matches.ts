import { useState } from 'react';

interface FoundMatches<Data> {
  readonly data: Data | undefined;
  readonly isError: boolean;
  readonly isPlaceholderData: boolean;
}

// The matches to show. A new phrase whose search fails keeps the last ones in view, as one that still
// loads does. A change of account or filters keeps none.
export function useKeptMatches<Data>(
  found: FoundMatches<Data>,
  ...filters: readonly (string | boolean | undefined)[]
): Data | undefined {
  const scope = JSON.stringify(filters);
  const data = found.data;
  const [kept, setKept] = useState({ data, scope });

  // What stays in view while the answer loads belongs to the filters before.
  if (
    data !== undefined &&
    !found.isPlaceholderData &&
    (kept.data !== data || kept.scope !== scope)
  ) {
    setKept({ data, scope });
  }

  return data ?? (found.isError && kept.scope === scope ? kept.data : undefined);
}
