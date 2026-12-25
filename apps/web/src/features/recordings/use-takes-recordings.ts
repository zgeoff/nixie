import { useQuery } from '@tanstack/react-query';
import { buildOperationQuery } from '../../system/act/build-operation-query.ts';
import { useNixieClient } from '../../system/utils/use-nixie-client.ts';

// Whether nixie can listen to a recording now. No until the read answers, because an upload that
// nothing can listen to is refused.
export function useTakesRecordings(): boolean {
  const nixie = useNixieClient();
  const read = useQuery(buildOperationQuery(nixie, 'recordings.read', {}));

  return read.data?.isConnected === true;
}
