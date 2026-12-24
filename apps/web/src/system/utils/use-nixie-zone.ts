import { useQuery } from '@tanstack/react-query';
import { buildOperationQuery } from '../act/build-operation-query.ts';
import { useNixieClient } from './use-nixie-client.ts';

// The zone nixie is set to, or the browser's own until nixie answers.
export function useNixieZone(): string {
  const nixie = useNixieClient();
  const time = useQuery(buildOperationQuery(nixie, 'time.now', {}));

  return time.data?.timeZone ?? new Intl.DateTimeFormat().resolvedOptions().timeZone;
}
