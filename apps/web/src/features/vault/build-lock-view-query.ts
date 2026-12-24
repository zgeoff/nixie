import { queryOptions } from '@tanstack/react-query';
import { buildOperationQuery } from '../../system/act/build-operation-query.ts';
import type { NixieClient } from '../../system/types.ts';

// What nixie keeps of your locks. It changes in other tabs too, so each page that shows it reads it
// again.
export function buildLockViewQuery(nixie: NixieClient) {
  return queryOptions({
    ...buildOperationQuery(nixie, 'vault.read-lock', {}),
    refetchOnMount: 'always',
  });
}
