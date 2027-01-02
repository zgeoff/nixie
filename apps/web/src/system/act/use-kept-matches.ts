import type { QueryKey } from '@tanstack/react-query';
import { useQueryClient } from '@tanstack/react-query';
import { useState, useSyncExternalStore } from 'react';

interface FoundMatches<Data> {
  readonly data: Data | undefined;
  readonly isError: boolean;
  readonly isPlaceholderData: boolean;
}

interface AnsweredRead {
  readonly queryKey: QueryKey;
  readonly scope: string;
}

// The matches to show. While a new phrase or filter loads, and once it fails, the last ones stay in
// view. A change of owner, such as another conversation or account, keeps none after a failure. They
// are read from where the page keeps its reads, and a forget takes them out of there.
export function useKeptMatches<Data>(
  found: FoundMatches<Data>,
  ...owners: readonly (string | boolean | undefined)[]
): Data | undefined {
  const queryClient = useQueryClient();
  const [answered, setAnswered] = useState<AnsweredRead | null>(null);
  const scope = JSON.stringify(owners);
  const data = found.isPlaceholderData ? undefined : found.data;

  const last = useSyncExternalStore(
    (onChange) => queryClient.getQueryCache().subscribe(onChange),
    () => (answered === null ? undefined : queryClient.getQueryData<Data>(answered.queryKey)),
  );

  if (data !== undefined && (last !== data || answered?.scope !== scope)) {
    const read = queryClient
      .getQueryCache()
      .getAll()
      .find((query) => query.state.data === data);

    if (read !== undefined && (read.queryKey !== answered?.queryKey || answered.scope !== scope)) {
      setAnswered({ queryKey: read.queryKey, scope });
    }
  }

  if (data !== undefined) {
    return data;
  }

  const isHeld = found.isPlaceholderData || (found.isError && answered?.scope === scope);

  return isHeld ? last : undefined;
}
