import { buildOperationQuery } from '../act/build-operation-query.ts';
import type { NixieClient } from '../types.ts';

// Your passkeys, for each page that names them.
export function buildPasskeysQuery(nixie: NixieClient) {
  return buildOperationQuery(nixie, 'devices.list-passkeys', {});
}
