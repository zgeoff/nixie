import { useQuery } from '@tanstack/react-query';
import { buildOperationQuery } from '../act/build-operation-query.ts';
import { useNixieClient } from './use-nixie-client.ts';

// The zone nixie is set to, or null until nixie answers. When it can't say, the browser's own.
export function useNixieZone(): string | null {
  const nixie = useNixieClient();
  const time = useQuery(buildOperationQuery(nixie, 'time.now', {}));

  if (time.isPending) {
    return null;
  }

  return time.data?.timeZone ?? new Intl.DateTimeFormat().resolvedOptions().timeZone;
}
