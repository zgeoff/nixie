import { queryOptions } from '@tanstack/react-query';
import type { NixieClient } from '../../system/types.ts';

// What nixie keeps of your locks. It changes in other tabs too, so each page that shows it reads it
// again.
export function buildLockViewQuery(nixie: NixieClient) {
  return queryOptions({
    queryKey: ['session', 'read-lock'],
    queryFn: () => nixie.client.session.readLock({}),
    refetchOnMount: 'always',
  });
}
